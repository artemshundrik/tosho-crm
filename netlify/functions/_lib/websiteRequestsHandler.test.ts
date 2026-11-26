import { beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "test-site-key";
const TEAM = "00000000-0000-4000-8000-000000000001";
const SUBMISSION = "00000000-0000-4000-8000-0000000000aa";

let messageCount = 0;
const ingestEvent = vi.fn();
const writeEvent = vi.fn();
const deliverNotifications = vi.fn();

const query = () => {
  const chain: Record<string, unknown> = {};
  for (const name of ["select", "eq", "like", "gte", "update", "or"]) chain[name] = () => chain;
  chain.then = (resolve: (value: unknown) => void) => resolve({ count: messageCount, data: [], error: null });
  return chain;
};

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ schema: () => ({ from: () => query() }) }),
}));
vi.mock("./instagramRequests", () => ({
  ingestEvent: (...args: unknown[]) => ingestEvent(...args),
  writeEvent: (...args: unknown[]) => writeEvent(...args),
  loadSettings: async () => ({}),
}));
vi.mock("./digestDelivery", () => ({ loadMembers: async () => [] }));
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

  it("немає налаштування → 500 Not configured", async () => {
    delete process.env.WEBSITE_REQUESTS_KEY;
    const response = await call();
    expect(response.statusCode).toBe(500);
    expect(JSON.parse(response.body)).toEqual({ error: "Not configured" });
  });

  it("невірний ключ → 401, заявка не приймається", async () => {
    expect((await call({ key: "wrong" })).statusCode).toBe(401);
    expect((await call({ key: null })).statusCode).toBe(401);
    expect(ingestEvent).not.toHaveBeenCalled();
  });

  it("зламане тіло, порожнє ім'я, непридатний телефон → 400", async () => {
    expect((await call({ body: "{" })).statusCode).toBe(400);
    expect((await call({ body: body({ name: "   " }) })).statusCode).toBe(400);
    const phone = await call({ body: body({ phone: "12ab" }) });
    expect(phone.statusCode).toBe(400);
    expect(JSON.parse(phone.body)).toEqual({ error: "Невірний телефон" });
    expect(ingestEvent).not.toHaveBeenCalled();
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
        isTest: false,
      })
    );
    expect(writeEvent).not.toHaveBeenCalled();
  });

  it("англійська заявка лишає помітку EN, дубль не пише нічого", async () => {
    await call({ body: body({ lang: "en" }) });
    expect(writeEvent).toHaveBeenCalledWith(expect.anything(), { id: "req-1", team_id: TEAM }, "received", { note: "EN" });
    writeEvent.mockClear();
    ingestEvent.mockResolvedValue({ requestId: "req-1", created: false, duplicate: true });
    const response = await call({ body: body({ lang: "en" }) });
    expect(JSON.parse(response.body).duplicate).toBe(true);
    expect(writeEvent).not.toHaveBeenCalled();
  });

  it("збій бази → 500 без подробиць", async () => {
    ingestEvent.mockRejectedValue(new Error("db secret details"));
    const response = await call();
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain("secret");
  });
});
