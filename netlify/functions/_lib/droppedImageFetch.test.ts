import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `dropped-image-fetch` — картинка, перетягнута з чужого сайту у вікно
 * дизайн-задачі. Тут перевіряємо те, що робить її безпечним проксі: без входу
 * не ходить, заборонені адреси не тягне, не-картинку (і SVG) не віддає.
 */

const getUser = vi.fn();
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getUser } }),
}));

const assertSafeExternalUrl = vi.fn();
const fetchWithLimits = vi.fn();
vi.mock("./externalFetch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./externalFetch")>();
  return {
    ...actual,
    assertSafeExternalUrl: (url: string) => assertSafeExternalUrl(url),
    fetchWithLimits: (url: string, options: unknown) => fetchWithLimits(url, options),
  };
});

const { handler } = await import("../dropped-image-fetch");

const PNG = Buffer.from("89504e470d0a1a0a", "hex");

const call = (body: unknown, token: string | null = "jwt") =>
  handler({
    httpMethod: "POST",
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: JSON.stringify(body),
  });

const sourceReply = (status: number, contentType: string, body = PNG) => ({
  response: new Response(null, { status, headers: { "content-type": contentType } }),
  body,
});

beforeEach(() => {
  process.env.SUPABASE_URL = "http://supabase.test";
  process.env.SUPABASE_ANON_KEY = "anon";
  getUser.mockReset().mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
  assertSafeExternalUrl.mockReset().mockResolvedValue(new URL("https://cdn.example.com/a.png"));
  fetchWithLimits.mockReset();
});

describe("dropped-image-fetch", () => {
  it("без входу в CRM не ходить нікуди", async () => {
    expect((await call({ url: "https://cdn.example.com/a.png" }, null)).statusCode).toBe(401);
    getUser.mockResolvedValue({ data: { user: null }, error: new Error("bad jwt") });
    expect((await call({ url: "https://cdn.example.com/a.png" })).statusCode).toBe(401);
    expect(fetchWithLimits).not.toHaveBeenCalled();
  });

  it("внутрішню адресу не тягне", async () => {
    assertSafeExternalUrl.mockRejectedValue(new Error("private"));
    expect((await call({ url: "http://169.254.169.254/latest" })).statusCode).toBe(400);
    expect(fetchWithLimits).not.toHaveBeenCalled();
  });

  it("зайві поля в тілі відкидає", async () => {
    expect((await call({ url: "https://cdn.example.com/a.png", userId: "x" })).statusCode).toBe(400);
  });

  it("віддає картинку байтами з її типом", async () => {
    fetchWithLimits.mockResolvedValue(sourceReply(200, "image/png"));
    const result = await call({ url: "https://cdn.example.com/a.png" });
    expect(result.statusCode).toBe(200);
    const headers = result.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("image/png");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect("isBase64Encoded" in result && result.isBase64Encoded).toBe(true);
    expect(Buffer.from(result.body, "base64").equals(PNG)).toBe(true);
  });

  it("сторінку чи SVG замість картинки не віддає", async () => {
    fetchWithLimits.mockResolvedValue(sourceReply(200, "text/html; charset=utf-8"));
    expect((await call({ url: "https://site.example.com/page" })).statusCode).toBe(415);
    fetchWithLimits.mockResolvedValue(sourceReply(200, "image/svg+xml"));
    expect((await call({ url: "https://site.example.com/logo.svg" })).statusCode).toBe(415);
  });

  it("на 403 пробує вдруге з Referer, а відмову чесно повертає помилкою", async () => {
    fetchWithLimits.mockResolvedValue(sourceReply(403, "text/html"));
    const result = await call({ url: "https://cdn.example.com/a.png" });
    expect(result.statusCode).toBe(502);
    expect(fetchWithLimits).toHaveBeenCalledTimes(2);
  });
});
