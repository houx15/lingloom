/** How the page is being displayed: a browser tab, or an installed (standalone) web app such as an iOS Home Screen icon. */

export function isStandaloneDisplay(nav?: { standalone?: boolean }, matchMedia?: (query: string) => { matches: boolean }): boolean {
  if (nav?.standalone === true) return true;
  return Boolean(matchMedia?.("(display-mode: standalone)").matches);
}

export function isIosDevice(ua: string, platform = "", maxTouchPoints = 0): boolean {
  // Desktop Safari on iPadOS reports a Mac platform; only a touch Mac is an iPad.
  return /iPad|iPhone|iPod/.test(ua) || (platform === "MacIntel" && maxTouchPoints > 1);
}

export function currentDisplay() {
  if (typeof window === "undefined") return { standalone: false, ios: false };
  return {
    standalone: isStandaloneDisplay(window.navigator as Navigator & { standalone?: boolean }, (query) => window.matchMedia(query)),
    ios: isIosDevice(window.navigator.userAgent, window.navigator.platform, window.navigator.maxTouchPoints),
  };
}

/** Maps a Supabase sign-in error to a message key; anything unknown falls back to the raw text. */
export function signInErrorKey(message: string): "invalidCredentials" | "emailNotConfirmed" | "tooManyAttempts" | null {
  const text = message.toLowerCase();
  if (text.includes("invalid login credentials")) return "invalidCredentials";
  if (text.includes("email not confirmed")) return "emailNotConfirmed";
  if (text.includes("too many requests") || text.includes("over_request_rate_limit")) return "tooManyAttempts";
  return null;
}
