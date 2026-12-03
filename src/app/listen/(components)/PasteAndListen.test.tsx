import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PasteAndListen } from "@/app/listen/(components)/PasteAndListen";

vi.mock("@/components/player/privateTextClient", () => ({
  generatePrivateAudio: vi.fn(async () => new Blob(["audio"], { type: "audio/mpeg" })),
}));
vi.mock("@/components/player/usePlaybackPreferences", () => ({
  usePlaybackPreferences: () => ({
    preferences: { mode: "once", speed: 1, volume: 1, voiceId: "af_heart" },
    updatePreferences: vi.fn(),
  }),
}));

describe("private pasted audio", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("releases the generated audio when the listener clears it", async () => {
    const revoke = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:private-audio"),
      revokeObjectURL: revoke,
    });
    const view = render(<PasteAndListen />);

    fireEvent.change(screen.getByLabelText("Text to narrate"), {
      target: { value: "A short passage" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate audio" }));

    await waitFor(() => expect(screen.getByText("Your pasted text")).toBeTruthy());
    expect(screen.getByRole("button", { name: "Repeat selection" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear audio" }));

    expect(revoke).toHaveBeenCalledWith("blob:private-audio");
    expect(screen.queryByText("Your pasted text")).toBeNull();
    view.unmount();
  });
});
