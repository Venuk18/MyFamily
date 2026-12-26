import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { useTtsPlayerStore } from "../store/ttsPlayerStore";
import { MessageListenButton } from "./MessageListenButton";

const synthesizeMock = vi.fn();

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    synthesizeMessageAudio: (...args: unknown[]) => synthesizeMock(...args),
  };
});

class MockAudio {
  src = "";
  currentTime = 0;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  play = vi.fn().mockResolvedValue(undefined);
  pause = vi.fn();
}

describe("MessageListenButton", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    synthesizeMock.mockReset();
    useTtsPlayerStore.getState().stop();

    Object.defineProperty(window, "Audio", {
      writable: true,
      value: MockAudio,
    });
    URL.createObjectURL = vi.fn(() => "blob:mock-audio-url");
    URL.revokeObjectURL = vi.fn();
  });

  it("shows loading, plays audio, supports pause/resume, and prevents overlapping playback", async () => {
    let resolveFirst!: (val: { blob: Blob; detectedLanguage: string | null }) => void;
    synthesizeMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
    );

    render(
      <div>
        <MessageListenButton messageId="m1" text="నువ్వు ఎప్పుడు ఇంటికి వస్తావు?" />
        <MessageListenButton messageId="m2" text="See you at Sunday lunch!" />
      </div>,
    );

    const listenButtons = screen.getAllByRole("button", { name: /Listen to message/i });
    expect(listenButtons).toHaveLength(2);

    // Click Listen on first message
    fireEvent.click(listenButtons[0]);
    expect(await screen.findByText(/Generating\.\.\./i)).toBeInTheDocument();

    resolveFirst({ blob: new Blob(["wav"], { type: "audio/wav" }), detectedLanguage: "te-IN" });

    const pauseBtn = await screen.findByRole("button", { name: /Pause audio/i });
    fireEvent.click(pauseBtn);

    const resumeBtn = await screen.findByRole("button", { name: /Resume audio/i });
    fireEvent.click(resumeBtn);
    expect(await screen.findByRole("button", { name: /Pause audio/i })).toBeInTheDocument();

    // Clicking Listen on second message stops the first and revokes its URL
    synthesizeMock.mockResolvedValueOnce({
      blob: new Blob(["wav2"], { type: "audio/wav" }),
      detectedLanguage: "en-IN",
    });
    fireEvent.click(screen.getByRole("button", { name: /Listen to message/i }));

    await waitFor(() => {
      expect(useTtsPlayerStore.getState().activeMessageId).toBe("m2");
    });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock-audio-url");
  });

  it("displays error and retry button when synthesis fails, and cleans up on unmount", async () => {
    synthesizeMock
      .mockRejectedValueOnce(new Error("Sarvam TTS timed out"))
      .mockResolvedValueOnce({
        blob: new Blob(["wav"], { type: "audio/wav" }),
        detectedLanguage: "en-IN",
      });

    const { unmount } = render(<MessageListenButton messageId="m3" text="Hello family" />);

    fireEvent.click(screen.getByRole("button", { name: /Listen to message/i }));
    expect(await screen.findByText(/Sarvam TTS timed out/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Retry audio/i }));
    expect(await screen.findByRole("button", { name: /Pause audio/i })).toBeInTheDocument();

    unmount();
    expect(useTtsPlayerStore.getState().activeMessageId).toBeNull();
  });
});
