import { describe, expect, it } from "vitest";
import { isValidLoginIntent, LOGIN_INTENT_MAX_AGE_MS } from "@/lib/loginIntent";

describe("login intent validation", () => {
  const now = 1_800_000_000_000;
  const intent = (email: string, at = now - 1000) => JSON.stringify({ email, at });

  it("accepts a fresh intent for the authenticated email, case-insensitively", () => {
    expect(isValidLoginIntent(intent("learner@example.com"), "Learner@Example.com", now)).toBe(true);
  });

  it("rejects missing, malformed, stale, future, or mismatched intents", () => {
    expect(isValidLoginIntent(null, "learner@example.com", now)).toBe(false);
    expect(isValidLoginIntent("{", "learner@example.com", now)).toBe(false);
    expect(isValidLoginIntent(intent("learner@example.com", now - LOGIN_INTENT_MAX_AGE_MS), "learner@example.com", now)).toBe(false);
    expect(isValidLoginIntent(intent("learner@example.com", now + 1), "learner@example.com", now)).toBe(false);
    expect(isValidLoginIntent(intent("other@example.com"), "learner@example.com", now)).toBe(false);
  });
});
