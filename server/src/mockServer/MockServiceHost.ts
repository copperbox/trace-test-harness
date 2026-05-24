import http from 'node:http';
import type { MockServiceConfig } from './types';
import { renderDefault, type RespondResult } from './responders/default';
import { renderSchema } from './responders/schema';
import { renderPrometheus } from './responders/prometheus';

function render(config: MockServiceConfig): RespondResult {
  switch (config.format) {
    case 'prometheus':
      return renderPrometheus(config);
    case 'schema':
      return renderSchema(config);
    case 'default':
      return renderDefault(config);
    case 'otlp_only':
      // host should not have been created in this case; return 404-equivalent
      return {
        statusCode: 404,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'no health endpoint' }),
      };
  }
}

export class MockServiceHost {
  private config: MockServiceConfig;
  private server: http.Server | null = null;
  private running = false;

  constructor(config: MockServiceConfig) {
    this.config = { ...config };
  }

  start(): Promise<void> {
    if (this.running) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const server = http.createServer((req, res) => this.handle(req, res));
      server.on('error', (err) => {
        if (!this.running) {
          reject(err);
        }
      });
      server.listen(this.config.port, '127.0.0.1', () => {
        this.server = server;
        this.running = true;
        console.log(
          `[mockServer] ${this.config.serviceName} listening on 127.0.0.1:${this.config.port}`,
        );
        resolve();
      });
    });
  }

  stop(): Promise<void> {
    const server = this.server;
    if (!server || !this.running) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      server.close((err) => {
        this.running = false;
        this.server = null;
        if (err) reject(err);
        else {
          console.log(
            `[mockServer] ${this.config.serviceName} stopped (port ${this.config.port})`,
          );
          resolve();
        }
      });
    });
  }

  async updateConfig(patch: Partial<MockServiceConfig>): Promise<void> {
    const portChanged =
      patch.port !== undefined && patch.port !== this.config.port;
    this.config = { ...this.config, ...patch };
    if (portChanged && this.running) {
      await this.stop();
      await this.start();
    }
  }

  getConfig(): MockServiceConfig {
    return { ...this.config };
  }

  getUrl(): string {
    return `http://127.0.0.1:${this.config.port}/health`;
  }

  isRunning(): boolean {
    return this.running;
  }

  private handle(req: http.IncomingMessage, res: http.ServerResponse): void {
    try {
      const url = req.url ?? '/';
      const path = url.split('?')[0];
      if (path !== '/health') {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'not found' }));
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.statusCode = 405;
        res.setHeader('Allow', 'GET, HEAD');
        res.end();
        return;
      }

      const result = render(this.config);
      res.statusCode = result.statusCode;
      res.setHeader('Content-Type', result.contentType);
      if (req.method === 'HEAD') {
        res.statusCode = result.statusCode === 503 ? 503 : 200;
        res.end();
        return;
      }
      res.end(result.body);
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: 'mock host failure',
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }
}
