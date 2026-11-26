import { beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "test-site-key";
const TEAM = "00000000-0000-4000-8000-000000000001";
const SUBMISSION = "00000000-0000-4000-8000-0000000000aa";

let messageCount = 0;
let claimRows: unknown[] = [];
let alertedAt: string | null = null;
const ingestEvent = vi.fn();
const deliverNotifications = vi.fn();
const updates: Array<{ patch: unknown; calls: string[] }> = [];

const query = () => {
  const chain: Record<string, unknown> = {};
  const calls: string[] = [];
  for (const name of ["select", "eq", "like", "gte", "or", "is"]) {
    chain[name] = (...args: unknown[]) => {
      calls.push(`${name}:${args.join(",")}`);
      return chain;
    };
  }
  chain.update = (patch: unknown) => {
    updates.push({ patch, calls });
    return chain;
  };
  chain.maybeSingle = async () => ({ data: { website_alerted_at: alertedAt }, error: null });
  chain.then = (resolve: (value: unknown) => void) => resolve({ count: messageCount, data: claimRows, error: null });
  return chain;
};

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ schema: () => ({ from: () => query() }) }),
}));
vi.mock("./instagramRequests", () => ({
  ingestEvent: (...args: unknown[]) => ingestEvent(...args),
}));
vi.mock("./digestDelivery", () => ({
  loadMembers: async () => [{ teamId: TEAM, userId: "owner-1", accessRole: "owner", jobRole: "ceo" }],
}));
vi.mock("../_notificationDelivery", () => ({ deliverNotifications: (...args: unknown[]) => deliverNotifications(...args) }));

const { handler } = await import("../website-requests");

const body = (patch: Record<string, unknown> = {}) =>
  JSON.stringify({ submissionId: SUBMISSION, name: " Ольга ", phone: "067 123 45 67", email: "", message: "Привіт", lang: "uk", ...patch });
const call = (patch: { method?: string; key?: string | null; body?: string } = {}) =>
  handler({
    httpMethod: patch.method ?? "POST",
    headers: patch.key === null ? {} : { "x-tosho-key": patch.key ?? SECRET },
    body: patch.body ?? body(),
  });

beforeEach(() => {
  vi.clearAllMocks();
  messageCount = 0;
  claimRows = [];
  alertedAt = null;
  updates.length = 0;
  process.env.WEBSITE_REQUESTS_KEY = SECRET;
  process.env.WEBSITE_REQUESTS_TEAM_ID = TEAM;
  process.env.SUPABASE_URL = "http://localhost";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
  ingestEvent.mockResolvedValue({ requestId: "req-1", created: true, duplicate: false });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("website-requests handler", () => {
  it("не POST → 405", async () => expect((await call({ method: "GET" })).statusCode).toBe(405));

  it("немає ключа чи команди → 401, у журналі назва змінної без значення", async () => {
    delete process.env.WEBSITE_REQUESTS_KEY;
    const response = await call();
    expect(response.statusCode).toBe(401);
    expect(JSON.parse(response.body)).toEqual({ error: "Unauthorized" });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("WEBSITE_REQUESTS_KEY"));
    process.env.WEBSITE_REQUESTS_KEY = SECRET;
    delete process.env.WEBSITE_REQUESTS_TEAM_ID;
    expect((await call()).statusCode).toBe(401);
    expect(console.error).toHaveBeenLastCalledWith(expect.stringContaining("WEBSITE_REQUESTS_TEAM_ID"));
    expect(ingestEvent).not.toHaveBeenCalled();
  });

  it("немає адреси чи ключа бази → 500 Not configured", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const response = await call();
    expect(response.statusCode).toBe(500);
    expect(JSON.parse(response.body)).toEqual({ error: "Not configured" });
  });

  it("невірний ключ → 401, заявка не приймається", async () => {
    expect((await call({ key: "wrong" })).statusCode).toBe(401);
    expect((await call({ key: null })).statusCode).toBe(401);
    expect(ingestEvent).not.toHaveBeenCalled();
  });

  it("невірний ключ: лише один умовний update, без читання й upsert, і тривога йде", async () => {
    claimRows = [{ team_id: TEAM }];
    await call({ key: "wrong" });
    expect(updates).toHaveLength(1);
    expect(updates[0].calls.some((entry) => entry.startsWith("or:website_alerted_at.is.null"))).toBe(true);
    expect(deliverNotifications).toHaveBeenCalledTimes(1);
  });

  it("тривога про збій не глушиться свіжим claim від невірного ключа", async () => {
    claimRows = [{ team_id: TEAM }];
    messageCount = 30;
    alertedAt = new Date(Date.now() - 60_000).toISOString().replace(/\.\d{3}Z$/, ".777Z");
    await call();
    expect(deliverNotifications).toHaveBeenCalledTimes(1);
    deliverNotifications.mockClear();
    alertedAt = new Date(Date.now() - 60_000).toISOString().replace(/\.\d{3}Z$/, ".123Z");
    await call();
    expect(deliverNotifications).not.toHaveBeenCalled();
  });

  it("зламане тіло, порожнє ім'я, непридатний телефон → 400", async () => {
    expect((await call({ body: "{" })).statusCode).toBe(400);
    expect((await call({ body: body({ name: "   " }) })).statusCode).toBe(400);
    const phone = await call({ body: body({ phone: "12ab" }) });
    expect(phone.statusCode).toBe(400);
    expect(JSON.parse(phone.body)).toEqual({ error: "Невірний телефон" });
    expect(ingestEvent).not.toHaveBeenCalled();
  });

  it("відхилена заявка: тривога без особистих даних і попередження лише з назвами полів", async () => {
    claimRows = [{ team_id: TEAM }];
    const response = await call({ body: body({ lang: "de", name: "Секретне Ім'я" }) });
    expect(response.statusCode).toBe(400);
    expect(deliverNotifications).toHaveBeenCalledTimes(1);
    const sent = JSON.stringify(deliverNotifications.mock.calls[0]);
    expect(sent).not.toContain("Секретне");
    expect(sent).not.toContain("067");
    const warned = JSON.stringify((console.warn as ReturnType<typeof vi.fn>).mock.calls);
    expect(warned).toContain("lang");
    expect(warned).not.toContain("Секретне");
  });

  it("понад ліміт за годину → 429", async () => {
    messageCount = 30;
    expect((await call()).statusCode).toBe(429);
    expect(ingestEvent).not.toHaveBeenCalled();
  });

  it("добра заявка → 200 і передача в спільну чергу", async () => {
    const response = await call();
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ ok: true, requestId: "req-1", duplicate: false });
    expect(ingestEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        teamId: TEAM,
        channel: "website",
        kind: "ad",
        externalUserId: "site:380671234567",
        externalMessageId: `site:${SUBMISSION}`,
        displayName: "Ольга",
        contact: "067 123 45 67",
        email: null,
        receivedNote: null,
        isTest: false,
      })
    );
  });

  it("кривий e-mail не губить заявку: приймається з email null", async () => {
    const response = await call({ body: body({ email: "olena@gmail.c" }) });
    expect(response.statusCode).toBe(200);
    expect(ingestEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ email: null }));
    await call({ body: body({ email: "olena@gmail.com" }) });
    expect(ingestEvent).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ email: "olena@gmail.com" }));
  });

  it("англійська заявка несе помітку EN в єдину подію «Заявка прийшла»", async () => {
    await call({ body: body({ lang: "en" }) });
    expect(ingestEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ receivedNote: "EN" }));
  });

  it("збій бази → 500 без подробиць і з тривогою", async () => {
    claimRows = [{ team_id: TEAM }];
    ingestEvent.mockRejectedValue(new Error("db secret details"));
    const response = await call();
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain("secret");
    expect(deliverNotifications).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(deliverNotifications.mock.calls[0])).not.toContain("secret");
  });
});
