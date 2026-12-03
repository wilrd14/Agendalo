import { describe, expect, it } from "vitest";
import { signupTrialEnd } from "./signup-trial";

const day = 86400000;
const now = Date.parse("2026-12-03T12:00:00Z");
const start = "2026-12-04T14:00:00Z";

describe("PayPal signup trial", () => {
  it("interprets the reported future $0 cycle and calculates the first paid date", () => {
    expect(signupTrialEnd({ status: "ACTIVE", start_time: start,
      billing_info: { next_billing_time: "2026-12-04T10:00:00Z" } }, now))
      .toBe("2026-12-18T10:00:00.000Z");
  });
  it("does not start access until the timing guarantees at least 14 full days", () => {
    expect(signupTrialEnd({ status: "ACTIVE", start_time: "2026-12-03T13:00:00Z",
      billing_info: { next_billing_time: "2026-12-17T10:00:00Z" } }, now)).toBeNull();
    expect(signupTrialEnd({ status: "APPROVED", start_time: start }, now)).toBeNull();
  });
  it("never treats a plan that has already collected money as a new free trial", () => {
    expect(signupTrialEnd({ status: "ACTIVE", start_time: start,
      billing_info: { next_billing_time: new Date(Date.parse(start)+14*day).toISOString(),
        last_payment: { amount: { value: "85" } } } }, now)).toBeNull();
  });
});
