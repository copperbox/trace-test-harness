import { describe, it, expect, afterEach } from 'vitest';
import http from 'node:http';
import net from 'node:net';
import { MockServiceHost } from '../MockServiceHost';
import { HostRegistry } from '../HostRegistry';
import type { MockServiceConfig } from '../types';

const hostsToStop: MockServiceHost[] = [];
const registriesToStop: HostRegistry[] = [];

afterEach(async () => {
  while (hostsToStop.length) {
    const h = hostsToStop.pop()!;
    try {
      await h.stop();
    } catch {
      // ignore
    }
  }
  while (registriesToStop.length) {
    const r = registriesToStop.pop()!;
    try {
      await r.stopAll();
    } catch {
      // ignore
    }
  }
});

function track(h: MockServiceHost): MockServiceHost {
  hostsToStop.push(h);
  return h;
}

function trackRegistry(r: HostRegistry): HostRegistry {
  registriesToStop.push(r);
  return r;
}

function baseConfig(port: number, overrides: Partial<MockServiceConfig> = {}): MockServiceConfig {
  return {
    serviceId: 's1',
    serviceName: 'svc-one',
    port,
    format: 'default',
    healthState: 'ok',
    latencyMs: 42,
    dependencies: [
      { name: 'pg-main', type: 'database', state: 'ok', latencyMs: 5 },
      { name: 'redis', type: 'cache', state: 'warn', latencyMs: 7, skipped: false },
    ],
    ...overrides,
  };
}

interface FetchResult {
  status: number;
  contentType: string;
  body: string;
}

function fetchHealth(port: number, method: 'GET' | 'HEAD' = 'GET'): Promise<FetchResult> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, path: '/health', method, agent: false },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c as Buffer));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            contentType: String(res.headers['content-type'] ?? ''),
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

function canBindPort(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => {
      server.close(() => resolve(true));
    });
  });
}

describe('MockServiceHost', () => {
  it('responds with default JSON shape matching healthState and dependencies', async () => {
    const registry = trackRegistry(new HostRegistry());
    const port = registry.allocatePort();
    const host = track(new MockServiceHost(baseConfig(port)));
    await host.start();

    const res = await fetchHealth(port);
    expect(res.status).toBe(200);
    expect(res.contentType).toContain('application/json');
    const body = JSON.parse(res.body);
    expect(body.status).toBe('ok');
    expect(body.healthy).toBe(true);
    expect(body.latency_ms).toBe(42);
    expect(body.dependencies).toHaveLength(2);
    expect(body.dependencies[0]).toMatchObject({
      name: 'pg-main',
      type: 'database',
      state: 'ok',
      healthy: true,
      latency_ms: 5,
      skipped: false,
    });
    expect(body.dependencies[1]).toMatchObject({
      name: 'redis',
      type: 'cache',
      state: 'warn',
      healthy: false,
      latency_ms: 7,
    });
  });

  it('updateConfig changes state without restart', async () => {
    const registry = trackRegistry(new HostRegistry());
    const port = registry.allocatePort();
    const host = track(new MockServiceHost(baseConfig(port)));
    await host.start();

    await host.updateConfig({ healthState: 'critical' });
    const res = await fetchHealth(port);
    expect(res.status).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.status).toBe('critical');
    expect(body.healthy).toBe(false);
    expect(host.isRunning()).toBe(true);
  });

  it('switches to prometheus content type and exposition format', async () => {
    const registry = trackRegistry(new HostRegistry());
    const port = registry.allocatePort();
    const host = track(new MockServiceHost(baseConfig(port)));
    await host.start();

    await host.updateConfig({ format: 'prometheus' });
    const res = await fetchHealth(port);
    expect(res.status).toBe(200);
    expect(res.contentType).toContain('text/plain');
    expect(res.body).toContain('service_healthy 1');
    expect(res.body).toContain('# HELP dependency_health');
    expect(res.body).toContain('# TYPE dependency_health gauge');
    expect(res.body).toMatch(/dependency_health\{name="pg-main",type="database"\} 0/);
    expect(res.body).toMatch(/dependency_health\{name="redis",type="cache"\} 1/);
    expect(res.body).toMatch(/dependency_latency_ms\{name="pg-main",type="database"\} 5/);
  });

  it('HEAD returns 200 with empty body', async () => {
    const registry = trackRegistry(new HostRegistry());
    const port = registry.allocatePort();
    const host = track(new MockServiceHost(baseConfig(port)));
    await host.start();

    const res = await fetchHealth(port, 'HEAD');
    expect(res.status).toBe(200);
    expect(res.body).toBe('');
  });

  it('down healthState returns HTTP 503', async () => {
    const registry = trackRegistry(new HostRegistry());
    const port = registry.allocatePort();
    const host = track(
      new MockServiceHost(baseConfig(port, { healthState: 'down' })),
    );
    await host.start();

    const res = await fetchHealth(port);
    expect(res.status).toBe(503);
    const body = JSON.parse(res.body);
    expect(body.status).toBe('down');
    expect(body.healthy).toBe(false);
  });

  it('non /health path returns 404', async () => {
    const registry = trackRegistry(new HostRegistry());
    const port = registry.allocatePort();
    const host = track(new MockServiceHost(baseConfig(port)));
    await host.start();

    const res: FetchResult = await new Promise((resolve, reject) => {
      const req = http.request(
        { hostname: '127.0.0.1', port, path: '/other', method: 'GET', agent: false },
        (r) => {
          const chunks: Buffer[] = [];
          r.on('data', (c) => chunks.push(c as Buffer));
          r.on('end', () =>
            resolve({
              status: r.statusCode ?? 0,
              contentType: String(r.headers['content-type'] ?? ''),
              body: Buffer.concat(chunks).toString('utf8'),
            }),
          );
        },
      );
      req.on('error', reject);
      req.end();
    });
    expect(res.status).toBe(404);
  });

  it('otlp_only via registry creates no listener', async () => {
    const registry = trackRegistry(new HostRegistry());
    const port = registry.allocatePort();
    const host = await registry.ensureHost(
      baseConfig(port, { format: 'otlp_only', serviceId: 's-otlp' }),
    );
    expect(host).toBeNull();
    expect(registry.getHost('s-otlp')).toBeUndefined();
    expect(await canBindPort(port)).toBe(true);
  });

  it('stopping a host releases its port', async () => {
    const registry = trackRegistry(new HostRegistry());
    const port = registry.allocatePort();
    const host = new MockServiceHost(baseConfig(port));
    await host.start();
    expect(await canBindPort(port)).toBe(false);
    await host.stop();
    expect(host.isRunning()).toBe(false);
    expect(await canBindPort(port)).toBe(true);
  });
});
