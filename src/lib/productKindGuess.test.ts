import { describe, expect, it } from "vitest";
import { guessKindName, resolveGuessedKind } from "./productKindGuess";

describe("guessKindName — справжні назви з прорахунків (15.12.2026)", () => {
  it.each([
    ["Термос Smart, TM Discover", "Термоси та термокружки", "Термо"],
    ["Термогорнятко металеве з подвійними стінками та стрічкою, LAERTO, 450", null, "Термо"],
    ["CARTOON COLOURED, Еко-ручка з корпусом із переробленого паперу", "Ручки", "Ручка"],
    ["Куртка ka6113 MEN’S LIGHTWEIGHT SLEEVELESS FAKE DOWN JACKET", "Куртки / Софтшели", "Куртки"],
    ["Фліс ka911 FALCO - FULL ZIP MICROFLEECE JACKET", "Фліси", "Фліска"],
    ["Реглан LENNY, TM Floyd", null, "Худі"],
    ["Футболка поло SOL'S Spring II", null, "Футболка"],
    ["Кружка «PLATEADO» металева", "Кружки металеві", "Горнятко"],
    ["Еко-сумка з бавовни (35х41 см) 220 г/кв.м", null, "Шопер"],
    ["MO9469-03 - Torches | SOLO midocean", null, "Ліхтарики"],
  ])("%s → %s", (title, category, kind) => {
    expect(guessKindName(title, category)).toBe(kind);
  });

  it("назва мовчить — дивиться в категорію", () => {
    expect(guessKindName("Smart Discover 500", "Термоси та термопляшки")).toBe("Термо");
  });

  it("не вигадує, коли не знає", () => {
    expect(guessKindName("Пластикова пастка-тарілка для комах", null)).toBeNull();
    expect(guessKindName("", "")).toBeNull();
    expect(guessKindName(null)).toBeNull();
  });
});

describe("resolveGuessedKind", () => {
  const kinds = [
    { id: "1", name: "Футболка" },
    { id: "2", name: " термо " },
  ];
  it("звіряє з каталогом команди без регістру й пробілів", () => {
    expect(resolveGuessedKind(kinds, "Термос Smart")?.id).toBe("2");
    expect(resolveGuessedKind(kinds, "Футболка Roly")?.id).toBe("1");
  });
  it("вид, якого в каталозі нема, — null", () => {
    expect(resolveGuessedKind(kinds, "Ручка Volcano")).toBeNull();
  });
});
