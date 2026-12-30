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
      message: expect.stringContaining("not connected"),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("user messages", () => {
  it("never shows technical text from unexpected errors", async () => {
    const { userMessage } = await import("./client");
    expect(
      userMessage(new TypeError("null is not an object (evaluating 'i.machines')")),
    ).toBe(
      "Something unexpected happened. Please reload the page and try again. If it keeps happening, contact support.",
    );
  });
});
