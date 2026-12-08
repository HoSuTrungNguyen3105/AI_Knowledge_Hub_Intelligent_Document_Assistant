"use client";

import { useEffect } from "react";
import { wakePingUrl } from "../utils/wake-backend";

// Wake layer 4 - the session pinger Nguyên asked for: the frontend
// itself catches events and calls the pinger. Layers 1-3 (see
// utils/wake-backend.js) only fire while a page is loading; once the
// app has hydrated they go quiet, so a backend that falls back
// asleep MID-SESSION - the user reads a long page for 15+ minutes
// without an API call, or leaves the dashboard sitting in a tab -
// is only discovered when the next real request stalls on a full
// cold start.
//
// This component renders nothing and keeps a gentle heartbeat for
// the whole session:
//   - one ping on mount;
//   - a ping every KEEP_ALIVE_MS while the tab is VISIBLE (Render
//     free sleeps after ~15 idle minutes, so 10 minutes keeps an
//     actively used session warm; hidden tabs skip the interval so
//     a forgotten background tab cannot burn free-tier hours - the
//     visibility event below pings the moment the user returns);
//   - a ping on the "user is back" events: tab visible again,
//     window focus, network back online.
// Event pings share one throttle (at most one per THROTTLE_MS) so
// focus/visibility churn cannot spam the endpoint. Every ping is
// fire-and-forget with a bounded timeout and failures are swallowed:
// the wake banner stays the UI for a backend that is truly down.
const KEEP_ALIVE_MS = 10 * 60_000;
const THROTTLE_MS = 60_000;
const PING_TIMEOUT_MS = 10_000;

export function BackendPinger() {
  useEffect(() => {
    let lastPingAt = 0;

    const ping = () => {
      const now = Date.now();
      if (now - lastPingAt < THROTTLE_MS) return;
      lastPingAt = now;
      try {
        fetch(wakePingUrl(), {
          cache: "no-store",
          signal: AbortSignal.timeout(PING_TIMEOUT_MS),
        }).catch(() => {});
      } catch {
        // A wake ping must never surface as an app error.
      }
    };

    const tick = () => {
      if (document.visibilityState === "visible") ping();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") ping();
    };

    ping();
    const interval = setInterval(tick, KEEP_ALIVE_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", ping);
    window.addEventListener("online", ping);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", ping);
      window.removeEventListener("online", ping);
    };
  }, []);

  return null;
}
