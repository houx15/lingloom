import { describe, expect, it } from "vitest";
import { isIosDevice, isStandaloneDisplay, signInErrorKey } from "@/lib/display";

describe("display mode detection", () => {
  it("detects installed web apps from either signal", () => {
    expect(isStandaloneDisplay({ standalone: true }, (q) => ({ matches: q === "(display-mode: standalone)" }))).toBe(true);
    expect(isStandaloneDisplay({}, (q) => ({ matches: q === "(display-mode: standalone)" }))).toBe(true);
    expect(isStandaloneDisplay({}, () => ({ matches: false }))).toBe(false);
    expect(isStandaloneDisplay(undefined, undefined)).toBe(false);
  });

  it("recognises iPhone and touch iPad user agents", () => {
    expect(isIosDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)")).toBe(true);
    expect(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 5)).toBe(true);
    expect(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 0)).toBe(false);
  });

  it("maps Supabase sign-in errors to message keys", () => {
    expect(signInErrorKey("Invalid login credentials")).toBe("invalidCredentials");
    expect(signInErrorKey("Email not confirmed")).toBe("emailNotConfirmed");
    expect(signInErrorKey("Too many requests")).toBe("tooManyAttempts");
    expect(signInErrorKey("Something else")).toBeNull();
  });
});
