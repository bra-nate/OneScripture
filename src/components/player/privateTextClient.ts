import { type PlaybackVoiceId } from "@/components/player/types";

export async function generatePrivateAudio(
  text: string,
  voiceId: PlaybackVoiceId,
  signal: AbortSignal,
): Promise<Blob> {
  const response = await fetch("/api/audio/private-text", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, voiceId }),
    cache: "no-store",
    signal,
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? "Audio could not be generated. Try again.");
  }
  return response.blob();
}
