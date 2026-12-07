import { beforeEach, describe, expect, it, vi } from "vitest";

describe("toolbarHeights", () => {
  beforeEach(() => {
    vi.resetModules();
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    });
    vi.stubGlobal("window", { innerWidth: 390 });
  });

  it("переживає перезавантаження: новий модуль читає замір зі сховища", async () => {
    const first = await import("./toolbarHeights");
    first.rememberToolbarHeight("stock", 283.4);
    vi.resetModules();
    const second = await import("./toolbarHeights");
    expect(second.recallToolbarHeight("stock")).toBe(283);
  });

  it("на іншій ширині вікна не віддає чужий замір", async () => {
    const mod = await import("./toolbarHeights");
    mod.rememberToolbarHeight("stock", 283);
    vi.stubGlobal("window", { innerWidth: 1440 });
    expect(mod.recallToolbarHeight("stock")).toBeNull();
  });

  it("ігнорує сміття у сховищі", async () => {
    localStorage.setItem("tosho:toolbar-heights:v1", "{not json");
    const mod = await import("./toolbarHeights");
    expect(mod.recallToolbarHeight("stock")).toBeNull();
    mod.rememberToolbarHeight("stock", 60);
    expect(mod.recallToolbarHeight("stock")).toBe(60);
  });
});
