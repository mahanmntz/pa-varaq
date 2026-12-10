import { nationalIdCheckDigit } from "@varaq/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { loadConfig } from "./config";
import { createDb, type Db } from "./lib/db";
import { hashContact } from "./lib/hash";
import { createRedisStore } from "./lib/redis";

const FIXED_OTP = "123456";
const TEST_BOOK_TITLE = "[integration-test] بوف کور آزمایشی";

const LENDER = {
  phone: "09129990001",
  username: "it_lender_test",
  firstName: "سارا",
  lastName: "احمدی_تست",
  avatarId: 2,
  nationalId: `009990001${nationalIdCheckDigit("009990001")}`,
  birthDate: "1375/03/12",
};

const BORROWER = {
  phone: "09129990002",
  username: "it_borrower_test",
  firstName: "علی",
  lastName: "رضایی_تست",
  avatarId: 5,
  nationalId: `009990002${nationalIdCheckDigit("009990002")}`,
  birthDate: "1378/04/15",
};

const TEST_PHONES = [LENDER.phone, BORROWER.phone];
const TEST_USERNAMES = [LENDER.username, BORROWER.username];

function authHeader(token: string) {
  return { authorization: `Bearer ${token}` };
}

describe("API integration (Postgres + Redis)", () => {
  let app: FastifyInstance;
  let db: Db;
  let store: ReturnType<typeof createRedisStore>;
  let pepper: string;

  async function cleanupTestData() {
    const users = await db.user.findMany({
      where: { OR: [{ username: { in: TEST_USERNAMES } }, { phoneNumber: { in: TEST_PHONES } }] },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);

    const copies = userIds.length ? await db.bookCopy.findMany({ where: { ownerId: { in: userIds } }, select: { id: true } }) : [];
    const copyIds = copies.map((c) => c.id);

    if (userIds.length || copyIds.length) {
      await db.bookPassportEntry.deleteMany({
        where: { OR: [{ readerId: { in: userIds } }, { copyId: { in: copyIds } }] },
      });
      await db.loan.deleteMany({
        where: { OR: [{ lenderId: { in: userIds } }, { borrowerId: { in: userIds } }, { copyId: { in: copyIds } }] },
      });
      await db.bookCopy.deleteMany({ where: { ownerId: { in: userIds } } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
    }

    await db.bookEdition.deleteMany({ where: { title: TEST_BOOK_TITLE } });

    const redisKeys = [
      ...TEST_PHONES.flatMap((phone) => {
        const h = hashContact(`+98${phone.slice(1)}`, pepper);
        return [`otp:req:${h}`, `otp:ver:${h}`, `otp:code:${h}`];
      }),
      "rl:read:127.0.0.1",
      "rl:write:127.0.0.1",
    ];
    if (redisKeys.length) await store.client.del(...redisKeys);
  }

  beforeAll(async () => {
    const config = loadConfig({
      DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://varaq:varaq@localhost:5432/varaq?schema=public",
      REDIS_URL: process.env.REDIS_URL ?? "redis://localhost:6379",
      JWT_SECRET: process.env.JWT_SECRET ?? "integration-test-secret-0123456789",
      CONTACT_HASH_PEPPER: process.env.CONTACT_HASH_PEPPER ?? "integration-test-pepper",
      ...process.env,
      NODE_ENV: "test",
      DEV_FIXED_OTP: FIXED_OTP,
      REQUIRE_INVITE: "false",
      RATE_LIMIT_MAX: "200",
      RATE_LIMIT_WRITE_MAX: "100",
    });

    pepper = config.CONTACT_HASH_PEPPER;
    db = createDb();
    store = createRedisStore(config.REDIS_URL);
    await cleanupTestData();

    ({ app } = await buildApp({ config, db, store }));
  });

  afterAll(async () => {
    try {
      await cleanupTestData();
    } finally {
      if (app) await app.close();
      if (db) await db.$disconnect();
      if (store) await store.quit();
    }
  });

  it("covers phone OTP login, identity gate, privacy, and the full loan lifecycle", async () => {
    // 1. Phone OTP login & registration for lender using DEV_FIXED_OTP
    const reqOtp = await app.inject({
      method: "POST",
      url: "/auth/otp/request",
      payload: { phone: LENDER.phone },
    });
    expect(reqOtp.statusCode).toBe(200);
    expect(reqOtp.json()).toEqual({ sent: true, devCode: FIXED_OTP });

    const wrongOtp = await app.inject({
      method: "POST",
      url: "/auth/otp/verify",
      payload: { phone: LENDER.phone, code: "000000" },
    });
    expect(wrongOtp.statusCode).toBe(400);
    expect(wrongOtp.json().error.code).toBe("INVALID_OTP");

    const checkNew = await app.inject({
      method: "POST",
      url: "/auth/otp/verify",
      payload: { phone: LENDER.phone, code: FIXED_OTP },
    });
    expect(checkNew.statusCode).toBe(200);
    expect(checkNew.json()).toEqual({ registrationRequired: true });

    const registerLender = await app.inject({
      method: "POST",
      url: "/auth/otp/verify",
      payload: {
        phone: LENDER.phone,
        code: FIXED_OTP,
        registration: {
          firstName: LENDER.firstName,
          lastName: LENDER.lastName,
          username: LENDER.username,
          avatarId: LENDER.avatarId,
        },
      },
    });
    expect(registerLender.statusCode).toBe(200);
    const lenderSignup = registerLender.json<{
      registrationRequired: false;
      isNewUser: boolean;
      token: string;
      user: { id: string; identityVerified: boolean; karmaTokens: number };
    }>();
    expect(lenderSignup.registrationRequired).toBe(false);
    expect(lenderSignup.isNewUser).toBe(true);
    expect(lenderSignup.user.identityVerified).toBe(false);
    expect(lenderSignup.user.karmaTokens).toBe(1);

    // Returning user OTP login without registration
    const reloginReq = await app.inject({
      method: "POST",
      url: "/auth/otp/request",
      payload: { phone: LENDER.phone },
    });
    expect(reloginReq.statusCode).toBe(200);

    const reloginVerify = await app.inject({
      method: "POST",
      url: "/auth/otp/verify",
      payload: { phone: LENDER.phone, code: FIXED_OTP },
    });
    expect(reloginVerify.statusCode).toBe(200);
    const lenderRelogin = reloginVerify.json<{ registrationRequired: false; isNewUser: boolean; token: string }>();
    expect(lenderRelogin.isNewUser).toBe(false);
    const lenderToken = lenderRelogin.token;
    const lenderId = lenderSignup.user.id;

    // 2. Identity gate for adding a book before completing KYC
    const addBookBeforeKyc = await app.inject({
      method: "POST",
      url: "/copies",
      headers: authHeader(lenderToken),
      payload: {
        manual: { title: TEST_BOOK_TITLE, authors: ["نویسنده آزمایشی"] },
        condition: "GOOD",
        status: "AVAILABLE",
      },
    });
    expect(addBookBeforeKyc.statusCode).toBe(409);
    expect(addBookBeforeKyc.json().error.code).toBe("IDENTITY_REQUIRED");

    const verifyLenderKyc = await app.inject({
      method: "PATCH",
      url: "/users/me/identity",
      headers: authHeader(lenderToken),
      payload: { nationalId: LENDER.nationalId, birthDate: LENDER.birthDate },
    });
    expect(verifyLenderKyc.statusCode).toBe(200);
    expect(verifyLenderKyc.json().identityVerified).toBe(true);

    const addBookAfterKyc = await app.inject({
      method: "POST",
      url: "/copies",
      headers: authHeader(lenderToken),
      payload: {
        manual: { title: TEST_BOOK_TITLE, authors: ["نویسنده آزمایشی"] },
        condition: "GOOD",
        status: "AVAILABLE",
      },
    });
    expect(addBookAfterKyc.statusCode).toBe(201);
    const copyId = addBookAfterKyc.json<{ id: string; status: string }>().id;
    expect(addBookAfterKyc.json().status).toBe("AVAILABLE");

    // 3. Register borrower and test identity gate for borrowing
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/auth/otp/request",
          payload: { phone: BORROWER.phone },
        })
      ).statusCode,
    ).toBe(200);

    const registerBorrower = await app.inject({
      method: "POST",
      url: "/auth/otp/verify",
      payload: {
        phone: BORROWER.phone,
        code: FIXED_OTP,
        registration: {
          firstName: BORROWER.firstName,
          lastName: BORROWER.lastName,
          username: BORROWER.username,
          avatarId: BORROWER.avatarId,
        },
      },
    });
    expect(registerBorrower.statusCode).toBe(200);
    const borrowerToken = registerBorrower.json<{ token: string }>().token;

    const borrowBeforeKyc = await app.inject({
      method: "POST",
      url: "/loans",
      headers: authHeader(borrowerToken),
      payload: { copyId },
    });
    expect(borrowBeforeKyc.statusCode).toBe(409);
    expect(borrowBeforeKyc.json().error.code).toBe("IDENTITY_REQUIRED");

    const verifyBorrowerKyc = await app.inject({
      method: "PATCH",
      url: "/users/me/identity",
      headers: authHeader(borrowerToken),
      payload: { nationalId: BORROWER.nationalId, birthDate: BORROWER.birthDate },
    });
    expect(verifyBorrowerKyc.statusCode).toBe(200);
    expect(verifyBorrowerKyc.json().identityVerified).toBe(true);

    // 4. Privacy: GET /users/:id never returns last name, national code, phone or birth date
    const publicProfileRes = await app.inject({
      method: "GET",
      url: `/users/${lenderId}`,
      headers: authHeader(borrowerToken),
    });
    expect(publicProfileRes.statusCode).toBe(200);
    const publicProfile = publicProfileRes.json<Record<string, unknown>>();
    expect(Object.keys(publicProfile).sort()).toEqual(["avatarId", "firstName", "id", "karmaTokens", "trustScore", "username"]);
    expect(publicProfile).not.toHaveProperty("lastName");
    expect(publicProfile).not.toHaveProperty("nationalId");
    expect(publicProfile).not.toHaveProperty("phoneNumber");
    expect(publicProfile).not.toHaveProperty("birthDate");
    expect(publicProfile).not.toHaveProperty("contactHash");
    expect(publicProfile).not.toHaveProperty("identity");
    const serializedProfile = JSON.stringify(publicProfile);
    expect(serializedProfile).not.toContain(LENDER.lastName);
    expect(serializedProfile).not.toContain(LENDER.nationalId);
    expect(serializedProfile).not.toContain(LENDER.phone);
    expect(serializedProfile).not.toContain(LENDER.birthDate);

    // 5. Full loan lifecycle: request -> approve -> handover (with PIN) -> return (with PIN) + karma tokens
    const requestLoan = await app.inject({
      method: "POST",
      url: "/loans",
      headers: authHeader(borrowerToken),
      payload: { copyId },
    });
    expect(requestLoan.statusCode).toBe(201);
    const loanId = requestLoan.json<{ id: string; state: string; pin: string | null }>().id;
    expect(requestLoan.json().state).toBe("REQUESTED");
    expect(requestLoan.json().pin).toBeNull();

    const approveLoan = await app.inject({
      method: "POST",
      url: `/loans/${loanId}/approve`,
      headers: authHeader(lenderToken),
      payload: {},
    });
    expect(approveLoan.statusCode).toBe(200);
    const approved = approveLoan.json<{ state: string; pin: string | null }>();
    expect(approved.state).toBe("APPROVED");
    expect(approved.pin).toMatch(/^\d{4}$/);
    const handoverPin = approved.pin!;

    // Handover PIN is hidden from the borrower, and 1 token is locked from borrower's balance
    const borrowerViewApproved = await app.inject({
      method: "GET",
      url: `/loans/${loanId}`,
      headers: authHeader(borrowerToken),
    });
    expect(borrowerViewApproved.statusCode).toBe(200);
    expect(borrowerViewApproved.json().pin).toBeNull();

    expect((await app.inject({ method: "GET", url: "/users/me", headers: authHeader(borrowerToken) })).json().karmaTokens).toBe(0);
    expect((await app.inject({ method: "GET", url: "/users/me", headers: authHeader(lenderToken) })).json().karmaTokens).toBe(1);

    // Wrong handover PIN is rejected
    const wrongPin = handoverPin === "0000" ? "9999" : "0000";
    const badHandover = await app.inject({
      method: "POST",
      url: `/loans/${loanId}/handover`,
      headers: authHeader(borrowerToken),
      payload: { pin: wrongPin, condition: "GOOD" },
    });
    expect(badHandover.statusCode).toBe(400);
    expect(badHandover.json().error.code).toBe("WRONG_PIN");

    // Borrower enters handover PIN -> ACTIVE + return PIN revealed to borrower only
    const handover = await app.inject({
      method: "POST",
      url: `/loans/${loanId}/handover`,
      headers: authHeader(borrowerToken),
      payload: { pin: handoverPin, condition: "GOOD" },
    });
    expect(handover.statusCode).toBe(200);
    const active = handover.json<{ state: string; pin: string | null }>();
    expect(active.state).toBe("ACTIVE");
    expect(active.pin).toMatch(/^\d{4}$/);
    const returnPin = active.pin!;

    const lenderViewActive = await app.inject({
      method: "GET",
      url: `/loans/${loanId}`,
      headers: authHeader(lenderToken),
    });
    expect(lenderViewActive.statusCode).toBe(200);
    expect(lenderViewActive.json().pin).toBeNull();

    expect((await app.inject({ method: "GET", url: `/copies/${copyId}`, headers: authHeader(lenderToken) })).json().status).toBe(
      "LOANED_INTERNAL",
    );

    // Lender enters return PIN -> RETURNED; borrower's locked token is restored and lender earns +1
    const returned = await app.inject({
      method: "POST",
      url: `/loans/${loanId}/return`,
      headers: authHeader(lenderToken),
      payload: { pin: returnPin, condition: "GOOD" },
    });
    expect(returned.statusCode).toBe(200);
    expect(returned.json().state).toBe("RETURNED");
    expect(returned.json().pin).toBeNull();

    expect((await app.inject({ method: "GET", url: `/copies/${copyId}`, headers: authHeader(lenderToken) })).json().status).toBe(
      "AVAILABLE",
    );
    expect((await app.inject({ method: "GET", url: "/users/me", headers: authHeader(borrowerToken) })).json().karmaTokens).toBe(1);
    expect((await app.inject({ method: "GET", url: "/users/me", headers: authHeader(lenderToken) })).json().karmaTokens).toBe(2);
  });
});
