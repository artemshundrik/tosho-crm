import { describe, expect, it } from "vitest";
import { readDesignTaskProductUrl, toDesignTaskProductUrl } from "./designTaskProductUrl";

describe("toDesignTaskProductUrl", () => {
  it("доповнює голий домен https://", () => {
    expect(toDesignTaskProductUrl("avanprint.ua/shopper-42")).toBe("https://avanprint.ua/shopper-42");
  });

  it("зрізає рекламний хвіст", () => {
    expect(toDesignTaskProductUrl("https://shop.ua/item?id=5&utm_source=x&gclid=y")).toBe("https://shop.ua/item?id=5");
  });

  it("не приймає порожнє, текст і не-http", () => {
    expect(toDesignTaskProductUrl("")).toBeNull();
    expect(toDesignTaskProductUrl("   ")).toBeNull();
    expect(toDesignTaskProductUrl("немає")).toBeNull();
    expect(toDesignTaskProductUrl("посилання немає")).toBeNull();
    expect(toDesignTaskProductUrl("javascript:alert(1)")).toBeNull();
    expect(toDesignTaskProductUrl("ftp://shop.ua/a")).toBeNull();
  });

  it("читає з метаданих задачі", () => {
    expect(readDesignTaskProductUrl({ product_url: "https://shop.ua/a" })).toBe("https://shop.ua/a");
    expect(readDesignTaskProductUrl({ product_url: 5 })).toBeNull();
    expect(readDesignTaskProductUrl(null)).toBeNull();
  });
});
