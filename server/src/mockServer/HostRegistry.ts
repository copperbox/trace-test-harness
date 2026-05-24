import { MockServiceHost } from './MockServiceHost';
import type { MockServiceConfig } from './types';

const PORT_MIN = 4100;
const PORT_MAX = 4199;

export class HostRegistry {
  private hosts = new Map<string, MockServiceHost>();
  private nextPortCursor = PORT_MIN;

  async ensureHost(config: MockServiceConfig): Promise<MockServiceHost | null> {
    if (config.format === 'otlp_only') {
      await this.stopHost(config.serviceId);
      return null;
    }

    const existing = this.hosts.get(config.serviceId);
    if (existing) {
      await existing.updateConfig(config);
      return existing;
    }

    const host = new MockServiceHost(config);
    try {
      await host.start();
    } catch (err) {
      // host crashed during start — do not register
      throw err;
    }
    this.hosts.set(config.serviceId, host);
    return host;
  }

  async stopHost(serviceId: string): Promise<void> {
    const host = this.hosts.get(serviceId);
    if (!host) return;
    this.hosts.delete(serviceId);
    try {
      await host.stop();
    } catch {
      // ignore — host may already be down
    }
  }

  async stopAll(): Promise<void> {
    const all = Array.from(this.hosts.values());
    this.hosts.clear();
    await Promise.all(
      all.map((h) =>
        h.stop().catch(() => {
          /* swallow */
        }),
      ),
    );
  }

  getHost(serviceId: string): MockServiceHost | undefined {
    return this.hosts.get(serviceId);
  }

  list(): MockServiceHost[] {
    return Array.from(this.hosts.values());
  }

  allocatePort(): number {
    const inUse = new Set<number>();
    for (const host of this.hosts.values()) {
      inUse.add(host.getConfig().port);
    }
    for (let i = 0; i <= PORT_MAX - PORT_MIN; i++) {
      const candidate = PORT_MIN + ((this.nextPortCursor - PORT_MIN + i) % (PORT_MAX - PORT_MIN + 1));
      if (!inUse.has(candidate)) {
        this.nextPortCursor = candidate + 1;
        if (this.nextPortCursor > PORT_MAX) this.nextPortCursor = PORT_MIN;
        return candidate;
      }
    }
    throw new Error(`no free port in range ${PORT_MIN}-${PORT_MAX}`);
  }
}
