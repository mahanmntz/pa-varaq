import type { BookCondition, CopyStatus, LoanState, User } from "@prisma/client";
import { MAX_PIN_ATTEMPTS } from "@varaq/shared";
import { describe, expect, it } from "vitest";
import { HttpError } from "../../lib/errors";
import type { CatalogService } from "../catalog";
import type { CirclesService } from "../circles";
import type { UserRepository } from "../users/user.repository";
import { createUserService, toPublicUser } from "../users/user.service";
import { createCirculationService } from "./circulation.service";
import { TRUST } from "./loan-state-machine";
import type { LoanRepository, LoanRow } from "./loan.repository";

type FakeCopy = {
  id: string;
  ownerId: string;
  editionId: string;
  status: CopyStatus;
  condition: BookCondition;
  ownerNotes: string | null;
  createdAt: Date;
  updatedAt: Date;
  edition: {
    id: string;
    isbn: string | null;
    title: string;
    authors: string[];
    coverUrl: string | null;
  };
};

function makeUser(overrides: Partial<User> & { id: string }): User {
  return {
    username: overrides.id,
    contactHash: `hash-${overrides.id}`,
    avatarId: 1,
    karmaTokens: 1,
    trustScore: 80,
    status: "ACTIVE",
    listingBonusGranted: false,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    firstName: overrides.id,
    lastName: "Test",
    nationalId: "0013542419",
    phoneNumber: "09120000000",
    birthDate: "1375/01/01",
    ...overrides,
  };
}

function createFakeHarness() {
  const usersMap = new Map<string, User>([
    ["lender", makeUser({ id: "lender", karmaTokens: 1, trustScore: 90 })],
    ["borrower", makeUser({ id: "borrower", karmaTokens: 1, trustScore: 80 })],
  ]);

  const copiesMap = new Map<string, FakeCopy>([
    [
      "copy-1",
      {
        id: "copy-1",
        ownerId: "lender",
        editionId: "edition-1",
        status: "AVAILABLE",
        condition: "GOOD",
        ownerNotes: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        edition: {
          id: "edition-1",
          isbn: "9789643695002",
          title: "بوف کور",
          authors: ["صادق هدایت"],
          coverUrl: null,
        },
      },
    ],
  ]);

  type StoredLoan = Omit<LoanRow, "copy" | "lender" | "borrower">;
  const loansMap = new Map<string, StoredLoan>();
  let nextId = 1;

  const hydrateLoan = (raw: StoredLoan): LoanRow => {
    const copy = copiesMap.get(raw.copyId)!;
    const lender = usersMap.get(raw.lenderId)!;
    const borrower = raw.borrowerId ? usersMap.get(raw.borrowerId)! : null;
    return {
      ...raw,
      copy,
      lender: toPublicUser(lender),
      borrower: borrower ? toPublicUser(borrower) : null,
    };
  };

  const userRepo = {
    findById: async (id: string) => usersMap.get(id) ?? null,
    adjustTokens: async (id: string, delta: number) => {
      const user = usersMap.get(id);
      if (!user) return false;
      if (delta < 0 && user.karmaTokens < -delta) return false;
      user.karmaTokens += delta;
      return true;
    },
    adjustTrust: async (id: string, delta: number) => {
      const user = usersMap.get(id);
      if (!user) throw new Error("USER_NOT_FOUND");
      user.trustScore = Math.max(0, Math.min(100, user.trustScore + delta));
      user.status = user.trustScore < 30 ? "RESTRICTED" : "ACTIVE";
    },
  } as unknown as UserRepository;

  const loanRepo = {
    transaction: async <T>(fn: (tx: never) => Promise<T>) => fn(undefined as never),
    find: async (id: string) => {
      const row = loansMap.get(id);
      return row ? hydrateLoan(row) : null;
    },
    create: async (data: {
      copyId: string;
      lenderId: string;
      borrowerId?: string | null;
      externalBorrowerName?: string | null;
      state?: LoanState;
      dueDate?: Date | null;
      handoverCondition?: BookCondition | null;
      handoverAt?: Date | null;
    }) => {
      const id = `loan-${nextId++}`;
      const now = new Date("2026-01-01T00:00:00Z");
      const row: StoredLoan = {
        id,
        copyId: data.copyId,
        lenderId: data.lenderId,
        borrowerId: data.borrowerId ?? null,
        externalBorrowerName: data.externalBorrowerName ?? null,
        state: data.state ?? "REQUESTED",
        handoverPin: null,
        returnPin: null,
        pinAttempts: 0,
        handoverCondition: data.handoverCondition ?? null,
        returnCondition: null,
        tokenLocked: false,
        dueDate: data.dueDate ?? null,
        createdAt: now,
        handoverAt: data.handoverAt ?? null,
        returnedAt: null,
      };
      loansMap.set(id, row);
      return hydrateLoan(row);
    },
    moveState: async (id: string, from: LoanState, data: Partial<StoredLoan>) => {
      const row = loansMap.get(id);
      if (!row || row.state !== from) return false;
      Object.assign(row, data);
      return true;
    },
    bumpPinAttempts: async (id: string) => {
      const row = loansMap.get(id);
      if (row) row.pinAttempts += 1;
    },
    countOpenRequest: async (copyId: string, borrowerId: string) =>
      [...loansMap.values()].filter(
        (l) =>
          l.copyId === copyId &&
          l.borrowerId === borrowerId &&
          (l.state === "REQUESTED" || l.state === "APPROVED" || l.state === "ACTIVE" || l.state === "OVERDUE"),
      ).length,
    findOverdueCandidates: async (now: Date) =>
      [...loansMap.values()]
        .filter((l) => l.state === "ACTIVE" && l.dueDate !== null && l.dueDate < now)
        .map((l) => ({ id: l.id, borrowerId: l.borrowerId })),
  } as unknown as LoanRepository;

  const catalog = {
    getCopyOrThrow: async (id: string) => {
      const copy = copiesMap.get(id);
      if (!copy) throw new HttpError(404, "COPY_NOT_FOUND");
      return copy;
    },
    setCopyState: async (id: string, patch: { status?: CopyStatus; condition?: BookCondition }) => {
      const copy = copiesMap.get(id)!;
      Object.assign(copy, patch);
    },
  } as unknown as CatalogService;

  const service = createCirculationService({
    repo: loanRepo,
    catalog,
    users: createUserService(userRepo),
    circles: {} as CirclesService,
  });

  return {
    service,
    copies: copiesMap,
    user: (id: string) => usersMap.get(id)!,
    loan: (id: string) => loansMap.get(id)!,
  };
}

describe("PIN lockout", () => {
  it("locks handover after MAX_PIN_ATTEMPTS wrong attempts and rejects even the valid PIN", async () => {
    const h = createFakeHarness();
    const requested = await h.service.requestLoan("borrower", { copyId: "copy-1" });
    const approved = await h.service.approve("lender", requested.id, {});
    expect(approved.pin).toHaveLength(4);

    const wrongPin = approved.pin === "0000" ? "1111" : "0000";
    for (let attempt = 1; attempt <= MAX_PIN_ATTEMPTS; attempt++) {
      await expect(h.service.handover("borrower", approved.id, { pin: wrongPin, condition: "GOOD" })).rejects.toMatchObject({
        status: 400,
        code: "WRONG_PIN",
      });
      expect(h.loan(approved.id).pinAttempts).toBe(attempt);
    }

    const view = await h.service.get("borrower", approved.id);
    expect(view.pinLocked).toBe(true);

    await expect(h.service.handover("borrower", approved.id, { pin: approved.pin!, condition: "GOOD" })).rejects.toMatchObject({
      status: 429,
      code: "PIN_LOCKED",
    });
    expect(h.loan(approved.id).state).toBe("APPROVED");
  });

  it("resets attempts on handover and locks return after MAX_PIN_ATTEMPTS wrong attempts", async () => {
    const h = createFakeHarness();
    const requested = await h.service.requestLoan("borrower", { copyId: "copy-1" });
    const approved = await h.service.approve("lender", requested.id, {});
    const wrongHandoverPin = approved.pin === "0000" ? "1111" : "0000";

    // Two wrong attempts still leave room for a successful handover, which resets pinAttempts.
    await expect(h.service.handover("borrower", approved.id, { pin: wrongHandoverPin, condition: "GOOD" })).rejects.toThrow("WRONG_PIN");
    await expect(h.service.handover("borrower", approved.id, { pin: wrongHandoverPin, condition: "GOOD" })).rejects.toThrow("WRONG_PIN");

    const active = await h.service.handover("borrower", approved.id, { pin: approved.pin!, condition: "GOOD" });
    expect(active.state).toBe("ACTIVE");
    expect(active.pinLocked).toBe(false);
    expect(h.loan(approved.id).pinAttempts).toBe(0);
    expect(active.pin).toHaveLength(4);

    const wrongReturnPin = active.pin === "0000" ? "1111" : "0000";
    for (let attempt = 1; attempt <= MAX_PIN_ATTEMPTS; attempt++) {
      await expect(h.service.returnBook("lender", active.id, { pin: wrongReturnPin, condition: "GOOD" })).rejects.toMatchObject({
        status: 400,
        code: "WRONG_PIN",
      });
      expect(h.loan(active.id).pinAttempts).toBe(attempt);
    }

    await expect(h.service.returnBook("lender", active.id, { pin: active.pin!, condition: "GOOD" })).rejects.toMatchObject({
      status: 429,
      code: "PIN_LOCKED",
    });
    expect(h.loan(active.id).state).toBe("ACTIVE");
    expect(h.user("borrower").karmaTokens).toBe(0);
    expect(h.user("lender").karmaTokens).toBe(1);
  });
});

describe("karma token accounting", () => {
  it("deducts one borrower token on approve, then restores it and pays the lender +1 on return", async () => {
    const h = createFakeHarness();

    const requested = await h.service.requestLoan("borrower", { copyId: "copy-1" });
    expect(h.user("borrower").karmaTokens).toBe(1);
    expect(h.user("lender").karmaTokens).toBe(1);

    const approved = await h.service.approve("lender", requested.id, {});
    expect(approved.state).toBe("APPROVED");
    expect(h.loan(approved.id).tokenLocked).toBe(true);
    expect(h.user("borrower").karmaTokens).toBe(0);
    expect(h.user("lender").karmaTokens).toBe(1);

    const active = await h.service.handover("borrower", approved.id, { pin: approved.pin!, condition: "GOOD" });
    expect(active.state).toBe("ACTIVE");
    expect(h.user("borrower").karmaTokens).toBe(0);
    expect(h.user("lender").karmaTokens).toBe(1);

    const returned = await h.service.returnBook("lender", active.id, { pin: active.pin!, condition: "MINT" });
    expect(returned.state).toBe("RETURNED");
    expect(h.loan(returned.id).tokenLocked).toBe(false);
    expect(h.user("borrower").karmaTokens).toBe(1);
    expect(h.user("lender").karmaTokens).toBe(2);
    expect(h.user("borrower").trustScore).toBe(80 + TRUST.onTime);
    expect(h.copies.get("copy-1")!.status).toBe("AVAILABLE");
    expect(h.copies.get("copy-1")!.condition).toBe("MINT");
  });

  it("refunds a locked token when cancelling an approved loan, and leaves tokens untouched when cancelling a request", async () => {
    const h = createFakeHarness();

    const req1 = await h.service.requestLoan("borrower", { copyId: "copy-1" });
    await h.service.cancel("borrower", req1.id);
    expect(h.user("borrower").karmaTokens).toBe(1);
    expect(h.user("lender").karmaTokens).toBe(1);

    const req2 = await h.service.requestLoan("borrower", { copyId: "copy-1" });
    await h.service.approve("lender", req2.id, {});
    expect(h.user("borrower").karmaTokens).toBe(0);

    await h.service.cancel("lender", req2.id);
    expect(h.loan(req2.id).tokenLocked).toBe(false);
    expect(h.user("borrower").karmaTokens).toBe(1);
    expect(h.user("lender").karmaTokens).toBe(1);
  });

  it("rejects approval with NO_TOKENS if the borrower runs out of tokens before approval", async () => {
    const h = createFakeHarness();

    const requested = await h.service.requestLoan("borrower", { copyId: "copy-1" });
    h.user("borrower").karmaTokens = 0;

    await expect(h.service.approve("lender", requested.id, {})).rejects.toMatchObject({
      status: 409,
      code: "NO_TOKENS",
    });
    expect(h.loan(requested.id).state).toBe("REQUESTED");
    expect(h.user("borrower").karmaTokens).toBe(0);
    expect(h.user("lender").karmaTokens).toBe(1);
  });

  it("never modifies tokens for external loans", async () => {
    const h = createFakeHarness();
    const ext = await h.service.createExternal("lender", {
      copyId: "copy-1",
      borrowerName: "مریم",
      dueDate: new Date("2026-02-01T00:00:00Z"),
    });
    expect(h.user("lender").karmaTokens).toBe(1);

    await h.service.returnExternal("lender", ext.id, "GOOD");
    expect(h.user("lender").karmaTokens).toBe(1);
  });
});

describe("overdue sweep", () => {
  it("marks late ACTIVE loans OVERDUE, penalizes borrower trust, and ignores future or non-ACTIVE loans", async () => {
    const h = createFakeHarness();
    const pastDue = new Date("2026-01-10T00:00:00Z");
    const futureDue = new Date("2026-02-10T00:00:00Z");
    const now = new Date("2026-01-15T00:00:00Z");

    // Loan 1: late ACTIVE internal loan.
    const req1 = await h.service.requestLoan("borrower", { copyId: "copy-1" });
    const app1 = await h.service.approve("lender", req1.id, { dueDate: pastDue });
    const act1 = await h.service.handover("borrower", app1.id, { pin: app1.pin!, condition: "GOOD" });

    // Add two extra copies for control loans: one future-due ACTIVE, one past-due APPROVED (not handed over).
    const baseCopy = h.copies.get("copy-1")!;
    h.copies.set("copy-2", { ...baseCopy, id: "copy-2", status: "AVAILABLE" });
    h.copies.set("copy-3", { ...baseCopy, id: "copy-3", status: "AVAILABLE" });

    h.user("borrower").karmaTokens = 2;
    const req2 = await h.service.requestLoan("borrower", { copyId: "copy-2" });
    const app2 = await h.service.approve("lender", req2.id, { dueDate: futureDue });
    await h.service.handover("borrower", app2.id, { pin: app2.pin!, condition: "GOOD" });

    const req3 = await h.service.requestLoan("borrower", { copyId: "copy-3" });
    await h.service.approve("lender", req3.id, { dueDate: pastDue });

    const tokensBeforeSweep = h.user("borrower").karmaTokens;
    const moved = await h.service.markOverdue(now);

    expect(moved).toBe(1);
    expect(h.loan(act1.id).state).toBe("OVERDUE");
    expect(h.loan(app2.id).state).toBe("ACTIVE");
    expect(h.loan(req3.id).state).toBe("APPROVED");
    expect(h.user("borrower").trustScore).toBe(80 + TRUST.overdue);
    expect(h.user("borrower").karmaTokens).toBe(tokensBeforeSweep);

    // Re-running the sweep is idempotent and does not penalize again.
    expect(await h.service.markOverdue(now)).toBe(0);
    expect(h.user("borrower").trustScore).toBe(80 + TRUST.overdue);

    // Returning an OVERDUE loan settles tokens (+1 borrower, +1 lender) without the on-time trust bonus.
    const borrowerReturnView = await h.service.get("borrower", act1.id);
    await h.service.returnBook("lender", act1.id, { pin: borrowerReturnView.pin!, condition: "GOOD" });
    expect(h.user("borrower").karmaTokens).toBe(tokensBeforeSweep + 1);
    expect(h.user("lender").karmaTokens).toBe(2);
    expect(h.user("borrower").trustScore).toBe(80 + TRUST.overdue);
  });

  it("marks late external ACTIVE loans OVERDUE without touching trust", async () => {
    const h = createFakeHarness();
    const ext = await h.service.createExternal("lender", {
      copyId: "copy-1",
      borrowerName: "علی",
      dueDate: new Date("2026-01-10T00:00:00Z"),
    });

    const moved = await h.service.markOverdue(new Date("2026-01-15T00:00:00Z"));
    expect(moved).toBe(1);
    expect(h.loan(ext.id).state).toBe("OVERDUE");
    expect(h.user("lender").trustScore).toBe(90);
    expect(h.user("lender").karmaTokens).toBe(1);
  });
});
