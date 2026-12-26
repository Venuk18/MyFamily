import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { VoiceMicRecorder } from "./VoiceMicRecorder";

const transcribeVoiceMock = vi.fn();

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    transcribeVoice: (...args: unknown[]) => transcribeVoiceMock(...args),
  };
});

class MockMediaRecorder {
  static isTypeSupported = vi.fn(() => true);
  mimeType = "audio/webm";
  ondataavailable: ((event: BlobEvent) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;

  start() {
    // recording started
  }

  stop() {
    const blob = new Blob(["fake-audio"], { type: "audio/webm" });
    this.ondataavailable?.({ data: blob } as BlobEvent);
    this.onstop?.();
  }
}

function ComposerHarness({ onSend }: { onSend: (text: string) => void }) {
  const [draft, setDraft] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSend(draft);
      }}
    >
      <input
        aria-label="Message input"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      <VoiceMicRecorder
        onTranscribed={(text) => setDraft((prev) => (prev ? `${prev} ${text}` : text))}
      />
      <button type="submit">Send</button>
    </form>
  );
}

describe("VoiceMicRecorder", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    transcribeVoiceMock.mockReset();

    Object.defineProperty(window, "MediaRecorder", {
      writable: true,
      value: MockMediaRecorder,
    });

    Object.defineProperty(navigator, "mediaDevices", {
      writable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        }),
      },
    });
  });

  it("renders microphone button and handles permission denied", async () => {
    const deniedErr = new Error("Permission denied");
    deniedErr.name = "NotAllowedError";
    (navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      deniedErr,
    );

    const onSend = vi.fn();
    render(<ComposerHarness onSend={onSend} />);

    const micBtn = screen.getByRole("button", { name: /Speak message/i });
    fireEvent.click(micBtn);

    expect(await screen.findByText(/Microphone permission was denied/i)).toBeInTheDocument();
    expect(onSend).not.toHaveBeenCalled();
  });

  it("records, stops, inserts editable transcription without auto-sending, and allows edit+send", async () => {
    transcribeVoiceMock.mockResolvedValueOnce({
      transcribed_text: "See you at Sunday lunch",
      detected_language: "en-IN",
      status: "ok",
    });

    const onSend = vi.fn();
    render(<ComposerHarness onSend={onSend} />);

    fireEvent.click(screen.getByRole("button", { name: /Speak message/i }));
    const stopBtn = await screen.findByRole("button", { name: /Stop recording/i });
    fireEvent.click(stopBtn);

    const input = screen.getByLabelText("Message input") as HTMLInputElement;
    await waitFor(() => {
      expect(input.value).toBe("See you at Sunday lunch");
    });

    // Never sends automatically
    expect(onSend).not.toHaveBeenCalled();

    // User can edit and send
    fireEvent.change(input, { target: { value: `${input.value} at 1 PM!` } });
    fireEvent.click(screen.getByRole("button", { name: /Send/i }));
    expect(onSend).toHaveBeenCalledWith("See you at Sunday lunch at 1 PM!");
  });

  it("cancels recording without uploading", async () => {
    const onSend = vi.fn();
    render(<ComposerHarness onSend={onSend} />);

    fireEvent.click(screen.getByRole("button", { name: /Speak message/i }));
    const cancelBtn = await screen.findByRole("button", { name: /Cancel recording/i });
    fireEvent.click(cancelBtn);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Speak message/i })).toBeInTheDocument();
    });
    expect(transcribeVoiceMock).not.toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
  });

  it("shows retry option when transcription fails and succeeds on retry", async () => {
    transcribeVoiceMock
      .mockRejectedValueOnce(new Error("Sarvam STT timed out"))
      .mockResolvedValueOnce({
        transcribed_text: "Retry worked",
        detected_language: null,
        status: "ok",
      });

    const onSend = vi.fn();
    render(<ComposerHarness onSend={onSend} />);

    fireEvent.click(screen.getByRole("button", { name: /Speak message/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Stop recording/i }));

    expect(await screen.findByText(/Sarvam STT timed out/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Retry/i }));

    const input = screen.getByLabelText("Message input") as HTMLInputElement;
    await waitFor(() => {
      expect(input.value).toBe("Retry worked");
    });
  });
});
