import { afterEach, describe, expect, it, vi } from "vitest";
import { request } from "./client";

describe("offline", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("fails fast with a clear message and never calls fetch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("navigator", { onLine: false });
    await expect(request("/machines")).rejects.toMatchObject({
      code: "offline",
      message: expect.stringContaining("No internet"),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
