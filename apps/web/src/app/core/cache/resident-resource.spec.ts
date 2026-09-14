import { describe, expect, it, vi } from 'vitest';

import { ResidentResource } from './resident-resource';

describe('ResidentResource', () => {
  const TTL = 1_000;

  function clock(start = 0) {
    let current = start;
    return {
      now: () => current,
      advance: (ms: number) => {
        current += ms;
      },
    };
  }

  it('reports empty before anything has been loaded', () => {
    const resource = new ResidentResource<string>(TTL);
    expect(resource.freshnessFor('biz-1')).toBe('empty');
    expect(resource.hasResidentDataFor('biz-1')).toBe(false);
  });

  it('serves a cold read from the network and marks it fresh', async () => {
    const time = clock();
    const resource = new ResidentResource<string>(TTL, time.now);
    const loader = vi.fn().mockResolvedValue('value');

    const read = resource.read('biz-1', loader);

    expect(read.freshness).toBe('empty');
    expect(read.servedFromCache).toBe(false);
    expect(read.revalidating).toBe(true);
    await read.settled;

    expect(loader).toHaveBeenCalledTimes(1);
    expect(resource.freshnessFor('biz-1')).toBe('fresh');
  });

  it('short-circuits a fresh read without touching the network', async () => {
    const time = clock();
    const resource = new ResidentResource<string>(TTL, time.now);
    const loader = vi.fn().mockResolvedValue('value');

    await resource.read('biz-1', loader).settled;
    const second = resource.read('biz-1', loader);

    expect(second.servedFromCache).toBe(true);
    expect(second.revalidating).toBe(false);
    await expect(second.settled).resolves.toBeNull();
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('revalidates in the background once the TTL expired but keeps serving from cache', async () => {
    const time = clock();
    const resource = new ResidentResource<string>(TTL, time.now);
    const loader = vi.fn().mockResolvedValue('value');

    await resource.read('biz-1', loader).settled;
    time.advance(TTL + 1);

    expect(resource.freshnessFor('biz-1')).toBe('stale');

    const stale = resource.read('biz-1', loader);
    expect(stale.freshness).toBe('stale');
    expect(stale.servedFromCache).toBe(true);
    expect(stale.revalidating).toBe(true);

    await stale.settled;
    expect(loader).toHaveBeenCalledTimes(2);
    expect(resource.freshnessFor('biz-1')).toBe('fresh');
  });

  it('shares a single in-flight request across concurrent reads', async () => {
    const resource = new ResidentResource<string>(TTL);
    let resolveLoad: (value: string) => void = () => undefined;
    const loader = vi.fn().mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveLoad = resolve;
        })
    );

    const first = resource.read('biz-1', loader);
    const second = resource.read('biz-1', loader);
    const third = resource.load('biz-1', loader);

    expect(loader).toHaveBeenCalledTimes(1);

    resolveLoad('value');
    await Promise.all([first.settled, second.settled, third]);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('treats a different tenant as empty and never reuses the previous data', async () => {
    const resource = new ResidentResource<string>(TTL);
    const loader = vi.fn().mockResolvedValue('value');

    await resource.read('biz-1', loader).settled;

    expect(resource.freshnessFor('biz-2')).toBe('empty');
    const otherTenant = resource.read('biz-2', loader);
    expect(otherTenant.servedFromCache).toBe(false);

    await otherTenant.settled;
    expect(loader).toHaveBeenCalledTimes(2);
    // Coming back to the first business is a cold read again: the stamp moved.
    expect(resource.freshnessFor('biz-1')).toBe('empty');
  });

  it('does not stamp data as loaded when the request fails', async () => {
    const resource = new ResidentResource<string>(TTL);
    const loader = vi.fn().mockRejectedValue(new Error('offline'));

    await expect(resource.read('biz-1', loader).settled).rejects.toThrow('offline');
    expect(resource.freshnessFor('biz-1')).toBe('empty');
  });

  it('keeps resident data renderable but stale after markStale', async () => {
    const resource = new ResidentResource<string>(TTL);
    const loader = vi.fn().mockResolvedValue('value');

    await resource.read('biz-1', loader).settled;
    resource.markStale();

    expect(resource.freshnessFor('biz-1')).toBe('stale');
    expect(resource.hasResidentDataFor('biz-1')).toBe(true);
  });

  it('drops resident data on invalidate', async () => {
    const resource = new ResidentResource<string>(TTL);
    const loader = vi.fn().mockResolvedValue('value');

    await resource.read('biz-1', loader).settled;
    resource.invalidate();

    expect(resource.freshnessFor('biz-1')).toBe('empty');
  });

  it('reload supersedes an in-flight request instead of joining it', async () => {
    const resource = new ResidentResource<string>(TTL);
    const resolvers: ((value: string) => void)[] = [];
    const loader = vi.fn().mockImplementation(
      () => new Promise<string>((resolve) => resolvers.push(resolve))
    );

    const joined = resource.load('biz-1', loader);
    const superseding = resource.reload('biz-1', loader);

    expect(loader).toHaveBeenCalledTimes(2);

    resolvers[0]('stale-response');
    resolvers[1]('post-mutation-response');

    await expect(joined).resolves.toBe('stale-response');
    await expect(superseding).resolves.toBe('post-mutation-response');
  });

  it('does not raise unhandled rejections when a read result is ignored', async () => {
    const resource = new ResidentResource<string>(TTL);
    const loader = vi.fn().mockRejectedValue(new Error('offline'));

    resource.read('biz-1', loader);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(loader).toHaveBeenCalledTimes(1);
  });
});
