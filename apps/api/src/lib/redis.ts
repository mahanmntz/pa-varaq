import { Redis } from "ioredis";

export type KeyValueStore = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  /** Increments a counter, setting its TTL on first use; returns the new value. */
  incr(key: string, ttlSeconds: number): Promise<number>;
};

export function createRedisStore(url: string): KeyValueStore & { client: Redis; quit(): Promise<unknown> } {
  const client = new Redis(url, { maxRetriesPerRequest: 3 });
  return {
    client,
    get: (key) => client.get(key),
    async set(key, value, ttl) {
      await client.set(key, value, "EX", ttl);
    },
    async del(key) {
      await client.del(key);
    },
    async incr(key, ttl) {
      const n = await client.incr(key);
      if (n === 1) await client.expire(key, ttl);
      return n;
    },
    quit: () => client.quit(),
  };
}
