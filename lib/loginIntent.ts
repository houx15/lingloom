export const LOGIN_INTENT_KEY = "lingloom-login-intent";
export const LOGIN_INTENT_MAX_AGE_MS = 60 * 60 * 1000;

export function isValidLoginIntent(raw: string | null, sessionEmail: string | null | undefined, now = Date.now()) {
  if (!raw || !sessionEmail) return false;
  try {
    const intent = JSON.parse(raw) as { email?: unknown; at?: unknown };
    if (typeof intent.email !== "string" || typeof intent.at !== "number") return false;
    const age = now - intent.at;
    return age >= 0
      && age < LOGIN_INTENT_MAX_AGE_MS
      && intent.email === sessionEmail.trim().toLowerCase();
  } catch {
    return false;
  }
}

export function consumeLoginIntent(sessionEmail: string | null | undefined) {
  if (typeof window === "undefined") return false;
  const raw = window.localStorage.getItem(LOGIN_INTENT_KEY);
  window.localStorage.removeItem(LOGIN_INTENT_KEY);
  return isValidLoginIntent(raw, sessionEmail);
}
