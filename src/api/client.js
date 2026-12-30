import { config } from "../config";
import { tokenStore } from "./token";

export class ApiError extends Error {
  constructor(message, { status = 0, code = "error", details } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => {
  onUnauthorized = fn;
};

const origin = () => globalThis.location?.origin ?? "http://localhost";

function buildUrl(path, query) {
  const url = new URL(config.apiUrl.replace(/\/$/, "") + path, origin());
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  }
  return url;
}

export const MESSAGES = {
  offline:
    "You're not connected to the internet. Check your Wi-Fi or mobile data and try again.",
  network: "We can't reach the server. Check your internet connection and try again.",
  timeout: "The server is taking too long to reply. Check your connection and try again.",
  badReply: "The server sent a reply we couldn't read. Please try again in a moment.",
  server:
    "Something went wrong on our side. Please try again in a moment. If it keeps happening, contact support.",
  unexpected:
    "Something unexpected happened. Please reload the page and try again. If it keeps happening, contact support.",
};

const STATUS_MESSAGES = {
  400: "We couldn't process that request. Please check what you entered and try again.",
  401: "Your session has ended. Please sign in again.",
  403: "You don't have access to this. Ask your administrator if you need it.",
  404: "We couldn't find what you asked for. It may have been removed. Go back and try again.",
  408: MESSAGES.timeout,
  413: "That file is too large. Choose a smaller one and try again.",
  429: "You've made too many requests in a short time. Please wait a minute and try again.",
  502: "The server is being updated right now. Please wait a minute and try again.",
  503: "The server is busy right now. Please wait a minute and try again.",
  504: "The server is taking too long to reply. Please try again in a moment.",
};

function statusMessage(status) {
  return (
    STATUS_MESSAGES[status] ??
    (status >= 500 ? MESSAGES.server : "That didn't work. Please try again.")
  );
}

export function userMessage(err) {
  return err instanceof ApiError ? err.message : MESSAGES.unexpected;
}

function withTimeout(signal) {
  if (typeof AbortSignal.timeout !== "function") return signal;
  const timeout = AbortSignal.timeout(config.apiTimeoutMs);
  return signal && AbortSignal.any
    ? AbortSignal.any([signal, timeout])
    : (signal ?? timeout);
}

async function readBody(res) {
  if (res.status === 204) return null;
  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("json")) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export async function request(
  path,
  { method = "GET", body, query, signal, auth = true } = {},
) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = tokenStore.get();
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  if (globalThis.navigator?.onLine === false) {
    throw new ApiError(MESSAGES.offline, {
      code: "offline",
    });
  }

  let res;
  try {
    res = await fetch(buildUrl(path, query), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: config.apiCredentials ? "include" : "same-origin",
      signal: withTimeout(signal),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    const timedOut = err?.name === "TimeoutError";
    throw new ApiError(
      timedOut
        ? MESSAGES.timeout
        : globalThis.navigator?.onLine === false
          ? MESSAGES.offline
          : MESSAGES.network,
      { code: timedOut ? "timeout" : "network" },
    );
  }

  const data = await readBody(res);
  if (res.ok) {
    if (data === null && method === "GET" && res.status !== 204) {
      throw new ApiError(MESSAGES.badReply, {
        status: res.status,
        code: "bad_response",
      });
    }
    return data;
  }

  if (res.status === 401 && auth) {
    tokenStore.clear();
    onUnauthorized();
  }
  throw new ApiError(
    res.status >= 500
      ? statusMessage(res.status)
      : (data?.message ?? statusMessage(res.status)),
    {
      status: res.status,
      code: data?.code ?? "http_error",
      details: data?.details,
    },
  );
}
