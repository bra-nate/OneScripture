import { PLAYBACK_VOICES, type PlaybackVoiceId } from "@/components/player/types";

export const MAX_PRIVATE_TEXT_CHARACTERS = 2_000;
export const MAX_PRIVATE_REQUEST_BYTES = 8_192;

export interface PrivateTextRequest {
  text: string;
  voiceId: PlaybackVoiceId;
}

export function parsePrivateTextRequest(value: unknown): PrivateTextRequest {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Enter text to listen to.");
  }
  const input = value as Record<string, unknown>;
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text || text.length > MAX_PRIVATE_TEXT_CHARACTERS) {
    throw new Error(`Enter between 1 and ${MAX_PRIVATE_TEXT_CHARACTERS} characters.`);
  }
  if (!PLAYBACK_VOICES.includes(input.voiceId as PlaybackVoiceId)) {
    throw new Error("Choose an available voice.");
  }
  return { text, voiceId: input.voiceId as PlaybackVoiceId };
}
