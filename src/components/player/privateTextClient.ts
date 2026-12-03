import { type PlaybackVoiceId } from "@/components/player/types";

const POLL_INTERVAL_MS = 2_000;
/** Matches verse preparation: bounded, then the listener can try again. */
const PREPARE_TIMEOUT_MS = 120_000;

/**
 * Queues pasted text for the Kokoro worker, waits for the MP3, downloads it,
 * then tells the server to delete its copy. Only the returned Blob remains.
 */
export async function generatePrivateAudio(
  text: string,
  voiceId: PlaybackVoiceId,
  signal: AbortSignal,
): Promise<Blob> {
  const created = await fetch("/api/audio/private-text", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, voiceId }),
    cache: "no-store",
    signal,
  });
  const { jobId } = (await readJson(created)) as { jobId: string };
  const jobUrl = `/api/audio/private-text/${encodeURIComponent(jobId)}`;

  try {
    const startedAt = Date.now();
    for (;;) {
      const status = (await readJson(
        await fetch(jobUrl, { cache: "no-store", signal }),
      )) as { status: "preparing" | "ready" | "failed"; url?: string };
      if (status.status === "ready" && status.url) {
        const audio = await fetch(status.url, { signal });
        if (!audio.ok) throw new Error("Audio could not be downloaded. Try again.");
        return await audio.blob();
      }
      if (status.status === "failed") {
        throw new Error("Audio could not be generated. Try again.");
      }
      if (Date.now() - startedAt > PREPARE_TIMEOUT_MS) {
        throw new Error("The narrator is busy right now. Try again in a moment.");
      }
      await wait(POLL_INTERVAL_MS, signal);
    }
  } finally {
    // Success, failure or cancel: the server copy is no longer needed.
    void fetch(jobUrl, { method: "DELETE", keepalive: true }).catch(() => undefined);
  }
}

async function readJson(response: Response): Promise<unknown> {
  const body = (await response.json().catch(() => null)) as
    | { error?: { message?: string } }
    | null;
  if (!response.ok) {
    throw new Error(body?.error?.message ?? "Audio could not be generated. Try again.");
  }
  return body;
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}
