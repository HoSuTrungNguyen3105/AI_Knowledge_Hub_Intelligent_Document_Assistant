// Auth token storage: the token pair lives in localStorage and
// travels with every request — the access token in the
// Authorization header, the refresh token in the refresh call's
// payload. Cookies were dropped for this: the frontend and backend
// are different sites (onrender.com is a public suffix), so the
// browser withheld the session cookies on cross-site requests and
// kept logging the user out mid-session.
const ACCESS_KEY = "mf_access_token";
const REFRESH_KEY = "mf_refresh_token";

// Fallback for environments without localStorage (SSR, tests):
// the same values are kept in memory so callers never crash.
const memory = { access: null, refresh: null };

function storage() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function read(key, slot) {
  const store = storage();
  if (store) {
    try {
      const value = store.getItem(key);
      if (value) return value;
    } catch {
      // fall through to the in-memory copy
    }
  }
  return memory[slot];
}

function write(key, slot, value) {
  memory[slot] = value;
  const store = storage();
  if (store) {
    try {
      if (value) store.setItem(key, value);
      else store.removeItem(key);
    } catch {
      // the in-memory copy above already kept the value
    }
  }
}

export function getAccessToken() {
  return read(ACCESS_KEY, "access");
}

export function getRefreshToken() {
  return read(REFRESH_KEY, "refresh");
}

export function storeTokens(tokens) {
  if (!tokens) return;
  if (tokens.access_token) write(ACCESS_KEY, "access", tokens.access_token);
  if (tokens.refresh_token) write(REFRESH_KEY, "refresh", tokens.refresh_token);
}

export function clearTokens() {
  write(ACCESS_KEY, "access", null);
  write(REFRESH_KEY, "refresh", null);
}

export function authHeaders() {
  const token = getAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}
