// Shared backend wake-up helper for every wake layer, plus the
// backend origins every caller (server and browser) builds from.
//
// Both Render services sleep when idle. Four signals now race to
// start the backend's wake-up as early as possible:
//   1. instrumentation register() — when this server process boots;
//   2. proxy nudge — when a page is requested while this process
//      is warm but the backend has fallen asleep again;
//   3. the inline script in the root layout — as soon as the HTML
//      reaches the browser (that one pings wakePingUrl(), straight
//      at the backend origin);
//   4. BackendPinger (client component in the root layout) — an
//      event-driven heartbeat for the whole session: a ping on
//      mount, on tab-visible/focus/online, and every 10 minutes
//      while the tab is visible, so the backend cannot fall back
//      asleep mid-session.
// The server layers use BACKEND_URL; browser code uses
// NEXT_PUBLIC_BACKEND_URL. There is no proxy/rewrite in between any
// more: the browser calls the backend at its real origin, which is
// itself the loudest wake signal of all. This module must stay free
// of React/browser-only APIs so instrumentation and proxy can import
// it; browser code imports only the URL helpers from here.

export const WAKE_PING_PATH = "/api/v1/health/ping";

const FALLBACK_BACKEND_URL = "http://127.0.0.1:8000";
const WAKE_ATTEMPTS = 8;
const WAKE_INTERVAL_MS = 15_000;
const WAKE_TIMEOUT_MS = 30_000;
const NUDGE_THROTTLE_MS = 60_000;

export function getBackendUrl() {
  return process.env.BACKEND_URL || FALLBACK_BACKEND_URL;
}

export function backendPingUrl() {
  return `${getBackendUrl()}${WAKE_PING_PATH}`;
}

// The backend origin the BROWSER calls directly. Baked in at build
// time from NEXT_PUBLIC_BACKEND_URL; the default is the production
// backend so a missing variable still points at the real service
// instead of silently calling the frontend's own origin (which has
// no API any more once the rewrite is gone). Local development
// overrides it with http://localhost:8000 (frontend/.env.local).
const FALLBACK_PUBLIC_BACKEND_URL =
  "https://ai-knowledge-hub-intelligent-document.onrender.com";

export function publicBackendUrl() {
  return (process.env.NEXT_PUBLIC_BACKEND_URL || FALLBACK_PUBLIC_BACKEND_URL).replace(
    /\/+$/,
    "",
  );
}

export function wakePingUrl() {
  return `${publicBackendUrl()}${WAKE_PING_PATH}`;
}

// A missing or localhost BACKEND_URL in production means every wake
// ping goes nowhere and the backend only wakes when the browser's
// own direct API calls arrive — later than this helper can manage.
// Say so loudly once at boot instead of failing silently; never
// throw, the frontend must still boot.
export function warnIfBackendUrlMisconfigured() {
  if (process.env.NODE_ENV !== "production") return;
  const configured = process.env.BACKEND_URL;
  if (!configured || /^(https?:\/\/)?(localhost|127\.0\.0\.1)([:/]|$)/.test(configured)) {
    console.warn(
      "[wake-backend] BACKEND_URL is missing or points at localhost in production; " +
        "server-side wake pings cannot reach the backend. " +
        "Set BACKEND_URL to the backend service URL.",
    );
  }
}

// Ping the backend until it answers OK, giving up after a bounded
// number of attempts. Never throws: a still-sleeping or unreachable
// backend is an expected state here, not an error.
export async function wakeBackend({
  attempts = WAKE_ATTEMPTS,
  intervalMs = WAKE_INTERVAL_MS,
  timeoutMs = WAKE_TIMEOUT_MS,
} = {}) {
  const url = backendPingUrl();
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
      if (response.ok) return true;
    } catch {
      // Backend still asleep or unreachable — keep trying for a while.
    }
    if (attempt < attempts) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }
  return false;
}

// Throttled fire-and-forget wake for per-request nudges: at most one
// wake sequence per throttle window per process, no matter how many
// page requests arrive. Returns the wake promise when a sequence was
// started (so callers with a waitUntil hook can keep it alive), or
// null when this call was throttled.
let lastNudgeAt = 0;

export function nudgeBackend() {
  const now = Date.now();
  if (now - lastNudgeAt < NUDGE_THROTTLE_MS) return null;
  lastNudgeAt = now;
  return wakeBackend();
}

