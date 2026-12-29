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

const STATUS_MESSAGES = {
  400: "The request was not accepted. Please check and try again.",
  403: "You do not have permission to do that.",
  404: "That could not be found.",
  408: "The server took too long to respond.",
  413: "That upload is too large.",
  429: "Too many requests. Please wait a moment and try again.",
  502: "The server is restarting. Please try again in a minute.",
  503: "The server is busy or restarting. Please try again in a minute.",
  504: "The server took too long to respond. Please try again.",
};

function statusMessage(status) {
  return (
    STATUS_MESSAGES[status] ??
    (status >= 500 ? "Something went wrong on the server." : "Request failed.")
  );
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
    throw new ApiError("No internet connection. Check your Wi-Fi or mobile data.", {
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
        ? "The server took too long to respond."
        : globalThis.navigator?.onLine === false
          ? "No internet connection. Check your Wi-Fi or mobile data."
          : "Cannot reach the server. Check your connection.",
      { code: timedOut ? "timeout" : "network" },
    );
  }

  const data = await readBody(res);
  if (res.ok) {
    if (data === null && method === "GET" && res.status !== 204) {
      throw new ApiError("The server sent an unexpected reply. Please try again.", {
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
  throw new ApiError(data?.message ?? statusMessage(res.status), {
    status: res.status,
    code: data?.code ?? "http_error",
    details: data?.details,
  });
}
