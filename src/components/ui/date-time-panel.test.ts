import { describe, expect, it } from "vitest";
import { defaultPresets, relativeDayLabel, shouldCloseAfter } from "./date-time-panel";

// Четвер, 17.12.2026, 10:07 — звичайний робочий ранок.
const THURSDAY = new Date(2026, 11, 17, 10, 7);
// П'ятниця ввечері: «+2 робочі дні» мусять перескочити вихідні.
const FRIDAY_EVENING = new Date(2026, 11, 18, 18, 30);

describe("defaultPresets", () => {
  it("дедлайн: жоден варіант не падає на вихідний", () => {
    for (const now of [THURSDAY, FRIDAY_EVENING]) {
      for (const preset of defaultPresets("deadline", now).filter((p) => !p.label.startsWith("Завтра, 18"))) {
        expect([0, 6]).not.toContain(preset.value.getDay());
      }
    }
  });

  it("дедлайн: «Сьогодні, 18:00» зникає ввечері", () => {
    expect(defaultPresets("deadline", THURSDAY)[0].label).toBe("Сьогодні, 18:00");
    expect(defaultPresets("deadline", FRIDAY_EVENING)[0].label).toBe("Завтра, 12:00");
  });

  it("дедлайн: +2 робочі дні з п'ятниці — це вівторок", () => {
    const plus2 = defaultPresets("deadline", FRIDAY_EVENING).find((p) => p.label === "+2 робочі дні")!;
    expect(plus2.value.getDay()).toBe(2);
    expect(plus2.value.getHours()).toBe(12);
  });

  it("нагадування: через годину округлено до 5 хвилин, понеділок — наступний", () => {
    const [soon, , monday] = defaultPresets("reminder", THURSDAY);
    expect(soon.value.getHours()).toBe(11);
    expect(soon.value.getMinutes() % 5).toBe(0);
    expect(monday.value.getDay()).toBe(1);
    expect(monday.value.getDate()).toBe(21);
    expect(monday.value.getHours()).toBe(10);
  });
});

describe("relativeDayLabel", () => {
  it("рахує від початку доби й узгоджує слово", () => {
    expect(relativeDayLabel(new Date(2026, 11, 17, 23, 0), THURSDAY)).toBe("сьогодні");
    expect(relativeDayLabel(new Date(2026, 11, 18, 0, 5), THURSDAY)).toBe("завтра");
    expect(relativeDayLabel(new Date(2026, 11, 20), THURSDAY)).toBe("через 3 дні");
    expect(relativeDayLabel(new Date(2026, 11, 28), THURSDAY)).toBe("через 11 днів");
    expect(relativeDayLabel(new Date(2027, 0, 7), THURSDAY)).toBe("через 21 день");
    expect(relativeDayLabel(new Date(2026, 11, 12), THURSDAY)).toBe("5 днів тому");
  });
});

describe("shouldCloseAfter", () => {
  it("день у панелі з часом не закриває — далі ставлять годину", () => {
    expect(shouldCloseAfter("day", true, false)).toBe(false);
    expect(shouldCloseAfter("day", false, false)).toBe(true);
    expect(shouldCloseAfter("preset", true, false)).toBe(true);
    expect(shouldCloseAfter("time", true, false)).toBe(false);
  });

  it("чернетка не закривається нічим, крім «Зберегти»", () => {
    for (const reason of ["day", "preset", "time", "clear"] as const) {
      expect(shouldCloseAfter(reason, true, true)).toBe(false);
    }
  });
});
