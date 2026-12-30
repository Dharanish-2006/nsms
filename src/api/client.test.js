import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, request, setUnauthorizedHandler } from "./client";
import { httpApi } from "./http";
import { tokenStore } from "./token";

const reply = (status, body) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: body === undefined ? {} : { "content-type": "application/json" },
  });

afterEach(() => {
  vi.unstubAllGlobals();
  tokenStore.clear();
  setUnauthorizedHandler(() => {});
});

describe("api client", () => {
  it("sends the token and builds the URL from the base path and query", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(200, { ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    tokenStore.set("abc");

    const data = await request("/machines", { query: { plant: "Plant 1", empty: "" } });

    expect(data).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("http://localhost/api/machines?plant=Plant+1");
    expect(init.headers.Authorization).toBe("Bearer abc");
  });

  it("returns null for 204 responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(204)));
    expect(await request("/x", { method: "DELETE" })).toBeNull();
  });

  it("gives a friendly message for a proxy 502 with an HTML body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
        headers: new Headers({ "content-type": "text/html" }),
        json: async () => {
          throw new Error("no json");
        },
      }),
    );
    await expect(request("/machines")).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining("updated"),
    });
  });

  it("rejects a GET whose reply is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "text/html" }),
        json: async () => {
          throw new Error("no json");
        },
      }),
    );
    await expect(request("/machines")).rejects.toMatchObject({ code: "bad_response" });
  });

  it("turns server errors into ApiError carrying the server's message", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(reply(422, { message: "Bad limits", code: "validation" })),
    );
    await expect(
      request("/thresholds", { method: "POST", body: {} }),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 422,
      code: "validation",
      message: "Bad limits",
    });
  });

  it("does not leak raw server error text for 5xx responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(500)));
    const err = await request("/x").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toContain("Something went wrong on our side");
    expect(err.message).not.toContain("boom");
  });

  it("clears the token and signs out on 401, except for login itself", async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(401, { message: "Expired" })));
    tokenStore.set("old");

    await expect(request("/machines")).rejects.toThrow("Expired");
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(tokenStore.get()).toBeNull();

    await expect(
      request("/auth/login", { method: "POST", auth: false }),
    ).rejects.toThrow();
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("reports an unreachable server in plain words", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(request("/x")).rejects.toMatchObject({
      code: "network",
      message: "We can't reach the server. Check your internet connection and try again.",
    });
  });

  it("asks the forecast endpoint for the chosen period", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(200, {}));
    vi.stubGlobal("fetch", fetchMock);
    await httpApi.reports.forecast("Plant 1", "last7", {});
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "http://localhost/api/reports/forecast?plant=Plant+1&range=last7",
    );
  });
});
