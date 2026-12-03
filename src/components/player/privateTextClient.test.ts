import { afterEach, describe, expect, it, vi } from "vitest";

import { generatePrivateAudio } from "@/components/player/privateTextClient";

const JOB_URL = "/api/audio/private-text/job-1";

function respond(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body, blob: async () => new Blob(["mp3"]) };
}

describe("generatePrivateAudio", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("queues the text, waits for the worker, downloads, then deletes the server copy", async () => {
    vi.useFakeTimers();
    const statuses = [{ status: "preparing" }, { status: "ready", url: "https://storage.test/a.mp3?token=x" }];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/audio/private-text") return respond({ jobId: "job-1" }, 202);
      if (url === JOB_URL && init?.method === "DELETE") return respond(null, 204);
      if (url === JOB_URL) return respond(statuses.shift());
      return respond(null);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = generatePrivateAudio("Be still.", "af_heart", new AbortController().signal);
    await vi.advanceTimersByTimeAsync(2_000);
    const blob = await result;

    expect(blob).toBeInstanceOf(Blob);
    const calls = fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? "GET"} ${url}`);
    expect(calls).toEqual([
      "POST /api/audio/private-text",
      `GET ${JOB_URL}`,
      `GET ${JOB_URL}`,
      "GET https://storage.test/a.mp3?token=x",
      `DELETE ${JOB_URL}`,
    ]);
  });

  it("surfaces a failed job and still cleans up", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/audio/private-text") return respond({ jobId: "job-1" }, 202);
      if (init?.method === "DELETE") return respond(null, 204);
      return respond({ status: "failed" });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      generatePrivateAudio("Be still.", "af_heart", new AbortController().signal),
    ).rejects.toThrow("Audio could not be generated");
    expect(fetchMock).toHaveBeenCalledWith(JOB_URL, expect.objectContaining({ method: "DELETE" }));
  });

  it("shows the server's message when queueing is refused", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      respond({ error: { message: "Too many requests. Try again in a minute." } }, 429)));

    await expect(
      generatePrivateAudio("Be still.", "af_heart", new AbortController().signal),
    ).rejects.toThrow("Too many requests");
  });
});
