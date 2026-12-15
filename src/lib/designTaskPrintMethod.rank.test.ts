import { describe, expect, it } from "vitest";
import { rankPrintMethods } from "./designTaskPrintMethod";

const all = ["Шовкодрук", "Тамподрук", "ДТФ", "Сублімація", "Флок", "Вишивка", "УФ-друк", "Деколь", "Гравіювання", "FLEX (плівка)"].map(
  (name, i) => ({ id: String(i), name })
);
const names = (list: { name: string }[]) => list.map((o) => o.name);

describe("rankPrintMethods", () => {
  it("без виду — шість найчастіших у порядку частоти, решта за абеткою", () => {
    const r = rankPrintMethods(all, null);
    expect(r.filteredByKind).toBe(false);
    expect(names(r.primary)).toEqual(["ДТФ", "УФ-друк", "Вишивка", "Гравіювання", "Деколь", "Шовкодрук"]);
    expect(names(r.rest)).toEqual(["Сублімація", "Тамподрук", "Флок", "FLEX (плівка)"]);
  });

  it("з видом — лише його нанесення, частіші першими", () => {
    const r = rankPrintMethods(all, ["Флок", "Вишивка", "ДТФ", "Сублімація"]);
    expect(r.filteredByKind).toBe(true);
    expect(names(r.primary)).toEqual(["ДТФ", "Вишивка", "Сублімація", "Флок"]);
    expect(r.rest).toHaveLength(6);
  });

  it("обране з «решти» лишається на виду", () => {
    const r = rankPrintMethods(all, null, "Флок");
    expect(names(r.primary)).toContain("Флок");
    expect(names(r.rest)).not.toContain("Флок");
  });

  it("вид без нанесень у довіднику — як без виду", () => {
    expect(rankPrintMethods(all, ["Невідоме"]).filteredByKind).toBe(false);
    expect(rankPrintMethods(all, []).filteredByKind).toBe(false);
  });
});
