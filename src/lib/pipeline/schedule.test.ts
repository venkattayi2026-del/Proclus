import { describe, it, expect } from "vitest";
import { isScheduleDue } from "./schedule";

// Wednesday 2026-07-29T09:00:00Z -- getUTCDay() === 3.
const WED_9AM = new Date("2026-07-29T09:00:00Z");

describe("isScheduleDue", () => {
  it("is not due on a day that doesn't match dayOfWeek", () => {
    expect(isScheduleDue({ dayOfWeek: 1, hourUtc: 9, lastTriggeredAt: null }, WED_9AM)).toBe(false);
  });

  it("is due on the matching day at/after the configured hour with no prior run", () => {
    expect(isScheduleDue({ dayOfWeek: 3, hourUtc: 9, lastTriggeredAt: null }, WED_9AM)).toBe(true);
  });

  it("is not due yet if the current hour is before the configured hour", () => {
    const earlier = new Date("2026-07-29T08:00:00Z");
    expect(isScheduleDue({ dayOfWeek: 3, hourUtc: 9, lastTriggeredAt: null }, earlier)).toBe(false);
  });

  it("is due once the current hour reaches or passes the configured hour", () => {
    const later = new Date("2026-07-29T14:00:00Z");
    expect(isScheduleDue({ dayOfWeek: 3, hourUtc: 9, lastTriggeredAt: null }, later)).toBe(true);
  });

  it("is not due again the same week if it already fired within the last 6 days", () => {
    const lastTriggeredAt = new Date("2026-07-26T09:00:00Z"); // 3 days before WED_9AM
    expect(isScheduleDue({ dayOfWeek: 3, hourUtc: 9, lastTriggeredAt }, WED_9AM)).toBe(false);
  });

  it("is due again once a full week has passed since the last run", () => {
    const lastTriggeredAt = new Date("2026-07-22T09:00:00Z"); // exactly 7 days before WED_9AM
    expect(isScheduleDue({ dayOfWeek: 3, hourUtc: 9, lastTriggeredAt }, WED_9AM)).toBe(true);
  });

  it("does not re-fire from a same-day retry a few minutes later", () => {
    const lastTriggeredAt = new Date("2026-07-29T09:00:00Z");
    const retry = new Date("2026-07-29T09:05:00Z");
    expect(isScheduleDue({ dayOfWeek: 3, hourUtc: 9, lastTriggeredAt }, retry)).toBe(false);
  });
});
