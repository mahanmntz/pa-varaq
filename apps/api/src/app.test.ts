import { Writable } from "node:stream";
import Fastify from "fastify";
import type { Redis } from "ioredis";
import { describe, expect, it, vi } from "vitest";
import { buildApp, createLoggerOptions } from "./app";
import { loadConfig, type Config } from "./config";
import type { Db } from "./lib/db";
import type { KeyValueStore } from "./lib/redis";
import { consoleOtpSender, createDefaultOtpSender } from "./modules/auth/auth.service";

describe("API log privacy", () => {
  it("redacts sensitive request fields and authorization headers from logs at any nesting depth", async () => {
    const output: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        output.push(chunk.toString());
        callback();
      },
    });
    const loggerOptions = createLoggerOptions("development");
    if (!loggerOptions) throw new Error("Development logging must be enabled");

    const app = Fastify({ logger: { ...loggerOptions, stream } });
    app.post("/__test/log-privacy", async (request) => {
      request.log.info(
        {
          request: {
            headers: request.headers,
            body: request.body,
          },
        },
        "request payload",
      );
      return { ok: true };
    });

    try {
      await app.inject({
        method: "POST",
        url: "/__test/log-privacy",
        headers: { authorization: "Bearer secret-token" },
        payload: {
          phone: "09121110001",
          nationalCode: "0012345678",
          birthDate: "1378/04/15",
          code: "123456",
          nested: {
            profile: {
              contact: { phone: "09998887766" },
              verification: { details: { otp: "654321" } },
            },
          },
        },
      });
    } finally {
      await app.close();
    }

    const logs = output.join("");
    for (const secret of ["Bearer secret-token", "09121110001", "0012345678", "1378/04/15", "123456", "09998887766", "654321"]) {
      expect(logs).not.toContain(secret);
    }
    expect(logs).toContain("[REDACTED]");
  });

  it("masks the phone number when using the development console sender", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

    await consoleOtpSender.send("09121110001", "123456");

    expect(log).toHaveBeenCalledWith("[otp] code for 09******01: 123456");
    expect(log.mock.calls.flat().join(" ")).not.toContain("09121110001");
  });

  it("does not select the console sender in production", async () => {
    const sender = createDefaultOtpSender("production");

    expect(sender).not.toBe(consoleOtpSender);
    await expect(sender.send("09121110001", "123456")).rejects.toThrow("OTP delivery provider is not configured for production");
  });
});

function createMemoryStore(client?: Redis): KeyValueStore & { client?: Redis } {
  const data = new Map<string, string>();
  return {
    client,
    get: async (key) => data.get(key) ?? null,
    set: async (key, value) => {
      data.set(key, value);
    },
    del: async (key) => {
      data.delete(key);
    },
    incr: async (key) => {
      const next = Number(data.get(key) ?? 0) + 1;
      data.set(key, String(next));
      return next;
    },
  };
}

function createFakeRedisClient() {
  const counts = new Map<string, number>();
  const client: Record<string, unknown> = {
    defineCommand: vi.fn((name: string) => {
      if (name === "rateLimit") {
        client.rateLimit = (
          key: string,
          timeWindow: number,
          _max: number,
          _continueExceeding: boolean,
          _exponentialBackoff: boolean,
          cb: (err: Error | null, res?: [number, number]) => void,
        ) => {
          const next = (counts.get(key) ?? 0) + 1;
          counts.set(key, next);
          cb(null, [next, timeWindow]);
        };
      } else {
        client[name] = vi.fn();
      }
    }),
  };
  return { client: client as unknown as Redis, counts };
}

function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    NODE_ENV: "test",
    API_PORT: 4000,
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    REDIS_URL: "redis://localhost:6379",
    JWT_SECRET: "test-secret-0123456789",
    CONTACT_HASH_PEPPER: "test-pepper",
    CORS_ORIGIN: "http://localhost:3000",
    REQUIRE_INVITE: false,
    RATE_LIMIT_WINDOW_MS: 60_000,
    RATE_LIMIT_MAX: 100,
    RATE_LIMIT_WRITE_MAX: 30,
    ...overrides,
  };
}

describe("API rate limiting", () => {
  it("loads sensible rate-limit defaults and allows env overrides", () => {
    const baseEnv = {
      DATABASE_URL: "postgresql://test:test@localhost:5432/test",
      JWT_SECRET: "test-secret-0123456789",
      CONTACT_HASH_PEPPER: "test-pepper",
    };

    const defaults = loadConfig(baseEnv);
    expect(defaults.RATE_LIMIT_WINDOW_MS).toBe(60_000);
    expect(defaults.RATE_LIMIT_MAX).toBe(100);
    expect(defaults.RATE_LIMIT_WRITE_MAX).toBe(30);

    const custom = loadConfig({
      ...baseEnv,
      RATE_LIMIT_WINDOW_MS: "15000",
      RATE_LIMIT_MAX: "250",
      RATE_LIMIT_WRITE_MAX: "40",
    });
    expect(custom.RATE_LIMIT_WINDOW_MS).toBe(15_000);
    expect(custom.RATE_LIMIT_MAX).toBe(250);
    expect(custom.RATE_LIMIT_WRITE_MAX).toBe(40);
  });

  it("limits read requests with the standard RATE_LIMITED error shape", async () => {
    const { app } = await buildApp({
      config: testConfig({ RATE_LIMIT_MAX: 2, RATE_LIMIT_WRITE_MAX: 1 }),
      db: {} as Db,
      store: createMemoryStore(),
      otpSender: { send: async () => undefined },
    });

    try {
      const first = await app.inject({ method: "GET", url: "/avatars" });
      expect(first.statusCode).toBe(200);
      expect(first.headers["x-ratelimit-limit"]).toBe("2");
      expect(first.headers["x-ratelimit-remaining"]).toBe("1");

      const second = await app.inject({ method: "GET", url: "/avatars" });
      expect(second.statusCode).toBe(200);
      expect(second.headers["x-ratelimit-remaining"]).toBe("0");

      const third = await app.inject({ method: "GET", url: "/avatars" });
      expect(third.statusCode).toBe(429);
      expect(third.json()).toEqual({
        error: {
          code: "RATE_LIMITED",
          message: expect.any(String),
        },
      });
    } finally {
      await app.close();
    }
  });

  it("applies stricter limits to write endpoints in a separate bucket from reads", async () => {
    const { app } = await buildApp({
      config: testConfig({ RATE_LIMIT_MAX: 4, RATE_LIMIT_WRITE_MAX: 2 }),
      db: {} as Db,
      store: createMemoryStore(),
      otpSender: { send: async () => undefined },
    });

    try {
      // Read traffic does not eat into the write bucket.
      for (let i = 0; i < 3; i++) {
        const res = await app.inject({ method: "GET", url: "/avatars" });
        expect(res.statusCode).toBe(200);
      }

      const w1 = await app.inject({ method: "POST", url: "/auth/otp/request", payload: { phone: "09121110001" } });
      expect(w1.statusCode).toBe(200);
      expect(w1.headers["x-ratelimit-limit"]).toBe("2");

      const w2 = await app.inject({ method: "POST", url: "/auth/otp/request", payload: { phone: "09121110002" } });
      expect(w2.statusCode).toBe(200);

      const w3 = await app.inject({ method: "POST", url: "/auth/otp/request", payload: { phone: "09121110003" } });
      expect(w3.statusCode).toBe(429);
      expect(w3.json().error.code).toBe("RATE_LIMITED");

      // Read bucket still has remaining capacity.
      const r4 = await app.inject({ method: "GET", url: "/avatars" });
      expect(r4.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("does not rate-limit /health", async () => {
    const { app } = await buildApp({
      config: testConfig({ RATE_LIMIT_MAX: 1, RATE_LIMIT_WRITE_MAX: 1 }),
      db: {} as Db,
      store: createMemoryStore(),
      otpSender: { send: async () => undefined },
    });

    try {
      for (let i = 0; i < 5; i++) {
        const res = await app.inject({ method: "GET", url: "/health" });
        expect(res.statusCode).toBe(200);
        expect(res.json()).toEqual({ ok: true });
        expect(res.headers["x-ratelimit-limit"]).toBeUndefined();
      }
    } finally {
      await app.close();
    }
  });

  it("uses the existing Redis client when provided by the store", async () => {
    const { client, counts } = createFakeRedisClient();
    const { app } = await buildApp({
      config: testConfig({ RATE_LIMIT_MAX: 1, RATE_LIMIT_WRITE_MAX: 1 }),
      db: {} as Db,
      store: createMemoryStore(client),
      otpSender: { send: async () => undefined },
    });

    try {
      expect(client.defineCommand).toHaveBeenCalledWith("rateLimit", expect.any(Object));

      const ok = await app.inject({ method: "GET", url: "/avatars" });
      expect(ok.statusCode).toBe(200);

      const limited = await app.inject({ method: "GET", url: "/avatars" });
      expect(limited.statusCode).toBe(429);
      expect(limited.json().error.code).toBe("RATE_LIMITED");

      expect([...counts.keys()]).toEqual(["rl:read:127.0.0.1"]);
      expect(counts.get("rl:read:127.0.0.1")).toBe(2);
    } finally {
      await app.close();
    }
  });
});
