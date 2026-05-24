import { describe, it, expect, afterEach } from 'vitest';
import net from 'node:net';
import { HostRegistry } from '../HostRegistry';
import type { MockServiceConfig } from '../types';

const registries: HostRegistry[] = [];

afterEach(async () => {
  while (registries.length) {
    const r = registries.pop()!;
    try {
      await r.stopAll();
    } catch {
      // ignore
    }
  }
});

function track(r: HostRegistry): HostRegistry {
  registries.push(r);
  return r;
}

function mkConfig(id: string, port: number, overrides: Partial<MockServiceConfig> = {}): MockServiceConfig {
  return {
    serviceId: id,
    serviceName: id,
    port,
    format: 'default',
    healthState: 'ok',
    latencyMs: 1,
    dependencies: [],
    ...overrides,
  };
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

describe('HostRegistry', () => {
  it('allocatePort returns distinct ports starting at 4100', async () => {
    const registry = track(new HostRegistry());
    const p1 = registry.allocatePort();
    expect(p1).toBe(4100);

    const h1 = await registry.ensureHost(mkConfig('a', p1));
    expect(h1).not.toBeNull();

    const p2 = registry.allocatePort();
    expect(p2).toBe(4101);
    const h2 = await registry.ensureHost(mkConfig('b', p2));
    expect(h2).not.toBeNull();

    expect(p1).not.toBe(p2);
  });

  it('ensureHost is idempotent — same config does not open a second listener', async () => {
    const registry = track(new HostRegistry());
    const port = registry.allocatePort();
    const h1 = await registry.ensureHost(mkConfig('svc', port));
    const h2 = await registry.ensureHost(mkConfig('svc', port));
    expect(h1).toBe(h2);
    expect(registry.list()).toHaveLength(1);
  });

  it('ensureHost with otlp_only format on existing host stops and removes it', async () => {
    const registry = track(new HostRegistry());
    const port = registry.allocatePort();
    await registry.ensureHost(mkConfig('svc', port));
    expect(registry.getHost('svc')).toBeDefined();

    const result = await registry.ensureHost(
      mkConfig('svc', port, { format: 'otlp_only' }),
    );
    expect(result).toBeNull();
    expect(registry.getHost('svc')).toBeUndefined();
    expect(await canBindPort(port)).toBe(true);
  });

  it('stopAll closes everything', async () => {
    const registry = track(new HostRegistry());
    const p1 = registry.allocatePort();
    await registry.ensureHost(mkConfig('a', p1));
    const p2 = registry.allocatePort();
    await registry.ensureHost(mkConfig('b', p2));

    expect(registry.list()).toHaveLength(2);
    await registry.stopAll();
    expect(registry.list()).toHaveLength(0);
    expect(await canBindPort(p1)).toBe(true);
    expect(await canBindPort(p2)).toBe(true);
  });

  it('stopHost removes a single host', async () => {
    const registry = track(new HostRegistry());
    const p1 = registry.allocatePort();
    await registry.ensureHost(mkConfig('a', p1));
    const p2 = registry.allocatePort();
    await registry.ensureHost(mkConfig('b', p2));

    await registry.stopHost('a');
    expect(registry.getHost('a')).toBeUndefined();
    expect(registry.getHost('b')).toBeDefined();
    expect(await canBindPort(p1)).toBe(true);
  });
});
