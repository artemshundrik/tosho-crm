import { describe, expect, it } from "vitest";
import { buildPrintMethodOptions, readDesignTaskPrintMethod } from "./designTaskPrintMethod";

describe("buildPrintMethodOptions", () => {
  it("лише активні, без дублів назв, за абеткою", () => {
    const options = buildPrintMethodOptions([
      { id: "1", name: "Шовкодрук" },
      { id: "2", name: "ДТФ" },
      { id: "3", name: "дтф " },
      { id: "4", name: "Вишивка", active: false },
      { id: "5", name: "  " },
    ]);
    expect(options.map((o) => o.name)).toEqual(["ДТФ", "Шовкодрук"]);
  });

  it("вимкнений метод, що вже стоїть у задачі, лишається у списку", () => {
    const options = buildPrintMethodOptions([{ id: "4", name: "Вишивка", active: false }], "Вишивка");
    expect(options).toEqual([{ id: "current:Вишивка", name: "Вишивка" }]);
  });
});

describe("readDesignTaskPrintMethod", () => {
  it("читає назву й ігнорує порожнє чи не-рядок", () => {
    expect(readDesignTaskPrintMethod({ print_method: " ДТФ " })).toBe("ДТФ");
    expect(readDesignTaskPrintMethod({ print_method: "" })).toBeNull();
    expect(readDesignTaskPrintMethod({ print_method: 5 })).toBeNull();
    expect(readDesignTaskPrintMethod(null)).toBeNull();
  });
});
