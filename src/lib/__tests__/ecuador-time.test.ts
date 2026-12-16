import { describe, it, expect, vi, afterEach } from "vitest";
import { ecuadorToday, ecuadorDateOf } from "@/lib/ecuador-time";

describe("ecuadorToday", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("usa el día de Ecuador aunque UTC ya sea el día siguiente (22:00 Ecuador)", () => {
    // 2026-12-15T03:00Z = 2026-12-14 22:00 en Ecuador (UTC-5)
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T03:00:00Z"));
    expect(ecuadorToday()).toBe("2026-12-14");
    expect(new Date().toISOString().slice(0, 10)).toBe("2026-12-15"); // el bug que evitamos
  });

  it("cambia de día a medianoche de Ecuador (05:00Z)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T04:59:59Z"));
    expect(ecuadorToday()).toBe("2026-12-14");
    vi.setSystemTime(new Date("2026-12-15T05:00:00Z"));
    expect(ecuadorToday()).toBe("2026-12-15");
  });

  it("ecuadorDateOf convierte un timestamp UTC a la fecha de Ecuador", () => {
    expect(ecuadorDateOf("2026-12-15T03:00:00Z")).toBe("2026-12-14");
  });
});
