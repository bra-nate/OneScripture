"use client";

import { useEffect, useRef, useState } from "react";

import { AudioPlayer } from "@/components/player/AudioPlayer";
import { PlayerPreferences } from "@/components/player/PlayerPreferences";
import { generatePrivateAudio } from "@/components/player/privateTextClient";
import { type AudioSelectionItem, type PlaybackPreferences, type PlaybackVoiceId } from "@/components/player/types";
import { usePlaybackPreferences } from "@/components/player/usePlaybackPreferences";
import { Button, Status, Surface } from "@/components/ui";
import { MAX_PRIVATE_TEXT_CHARACTERS } from "@/lib/audio/private-text";

type AudioState =
  | { status: "idle" }
  | { status: "generating" }
  | { status: "ready"; item: AudioSelectionItem }
  | { status: "error"; message: string };

export function PasteAndListen() {
  const [text, setText] = useState("");
  const [audio, setAudio] = useState<AudioState>({ status: "idle" });
  const { preferences, updatePreferences } = usePlaybackPreferences();
  const activeRequest = useRef<AbortController | null>(null);
  const activeUrl = useRef<string | null>(null);

  function clearAudio() {
    activeRequest.current?.abort();
    activeRequest.current = null;
    if (activeUrl.current) URL.revokeObjectURL(activeUrl.current);
    activeUrl.current = null;
    setAudio({ status: "idle" });
  }

  async function generate(voiceId: PlaybackVoiceId) {
    const submittedText = text.trim();
    if (!submittedText || submittedText.length > MAX_PRIVATE_TEXT_CHARACTERS) return;
    clearAudio();
    const controller = new AbortController();
    activeRequest.current = controller;
    setAudio({ status: "generating" });
    try {
      const blob = await generatePrivateAudio(submittedText, voiceId, controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      activeUrl.current = url;
      activeRequest.current = null;
      setAudio({
        status: "ready",
        item: { id: url, position: 0, reference: "Your pasted text", url },
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      activeRequest.current = null;
      setAudio({
        status: "error",
        message: error instanceof Error ? error.message : "Audio could not be generated.",
      });
    }
  }

  function handlePreferencesChange(changes: Partial<PlaybackPreferences>) {
    updatePreferences(changes);
    if (changes.voiceId && changes.voiceId !== preferences.voiceId &&
      (audio.status === "ready" || audio.status === "generating")) {
      void generate(changes.voiceId);
    }
  }

  useEffect(() => () => {
    activeRequest.current?.abort();
    if (activeUrl.current) URL.revokeObjectURL(activeUrl.current);
  }, []);

  return (
    <Surface className="grid gap-6 bg-surface p-6 md:p-8">
      <div>
        <p className="editorial-kicker">Your words, your session</p>
        <h2 className="mt-3 font-display text-3xl font-medium tracking-[-0.04em] text-text-primary md:text-4xl">
          Paste text to hear it
        </h2>
        <p className="mt-2 font-sans text-sm leading-6 text-text-muted">
          Your text and audio are used for this listening session. They are not saved to your library.
        </p>
      </div>

      <form onSubmit={(event) => { event.preventDefault(); void generate(preferences.voiceId); }}>
        <label className="mb-2 block font-sans text-sm font-semibold text-text-primary" htmlFor="listen-text">
          Text to narrate
        </label>
        <textarea
          className="min-h-48 w-full rounded-2xl border border-border bg-surface-strong p-4 font-sans text-base leading-7 text-text-primary outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-focus"
          id="listen-text"
          maxLength={MAX_PRIVATE_TEXT_CHARACTERS}
          onChange={(event) => { clearAudio(); setText(event.target.value); }}
          placeholder="Paste text here…"
          required
          value={text}
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <span className="font-sans text-xs text-text-muted">
            {text.length} / {MAX_PRIVATE_TEXT_CHARACTERS} characters
          </span>
          <div className="flex gap-2">
            {(audio.status === "ready" || audio.status === "generating") && (
              <Button onClick={clearAudio} type="button" variant="secondary">Clear audio</Button>
            )}
            <Button disabled={!text.trim() || audio.status === "generating"} type="submit">
              {audio.status === "generating" ? "Generating…" : "Generate audio"}
            </Button>
          </div>
        </div>
      </form>

      {audio.status === "generating" && (
        <Status label="Preparing your audio" role="status" tone="information">
          This may take a moment. Keep this page open.
        </Status>
      )}
      {audio.status === "error" && (
        <Status label="Could not prepare audio" role="alert" tone="danger">
          {audio.message}
        </Status>
      )}
      {audio.status === "ready" && (
        <AudioPlayer
          items={[audio.item]}
          key={audio.item.id}
          kind="pasted"
          onPreferencesChange={handlePreferencesChange}
          onRefreshItems={async () => [audio.item]}
          preferences={preferences}
          shouldAutoPlay
        />
      )}

      <PlayerPreferences onChange={handlePreferencesChange} preferences={preferences} />
    </Surface>
  );
}
