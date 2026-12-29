import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { clearClientTranslationCache, MessageTranslateControl } from "./MessageTranslateButton";

const translateMock = vi.fn();

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    translateMessage: (...args: unknown[]) => translateMock(...args),
  };
});

describe("MessageTranslateControl", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    translateMock.mockReset();
    clearClientTranslationCache();
  });

  it("does not translate automatically, translates on click, preserves original, and allows hiding", async () => {
    let resolveTranslate!: (val: unknown) => void;
    translateMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveTranslate = resolve;
        }),
    );

    render(
      <div>
        <p>నువ్వు ఎప్పుడు ఇంటికి వస్తావు?</p>
        <MessageTranslateControl messageId="msg-1" targetLanguage="en-IN" />
      </div>,
    );

    // Never translates automatically
    expect(translateMock).not.toHaveBeenCalled();

    const translateBtn = screen.getByRole("button", { name: /Translate message/i });
    fireEvent.click(translateBtn);

    expect(await screen.findByText(/Translating\.\.\./i)).toBeInTheDocument();

    resolveTranslate({
      message_id: "msg-1",
      original_text: "నువ్వు ఎప్పుడు ఇంటికి వస్తావు?",
      original_language: "te-IN",
      translated_text: "When are you coming home?",
      target_language: "en-IN",
      status: "ok",
    });

    expect(await screen.findByText("When are you coming home?")).toBeInTheDocument();
    // Original text remains permanently visible
    expect(screen.getByText("నువ్వు ఎప్పుడు ఇంటికి వస్తావు?")).toBeInTheDocument();
    expect(translateMock).toHaveBeenCalledWith("msg-1", "en-IN");

    // Hide translation returns to initial state
    fireEvent.click(screen.getByRole("button", { name: /Hide translation/i }));
    await waitFor(() => {
      expect(screen.queryByText("When are you coming home?")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /Show translation/i })).toBeInTheDocument();
  });

  it("shows error and retry button when translation fails, then succeeds on retry", async () => {
    translateMock
      .mockRejectedValueOnce(new Error("Sarvam Translate timed out"))
      .mockResolvedValueOnce({
        message_id: "msg-2",
        original_text: "When are you coming home?",
        original_language: "en-IN",
        translated_text: "మీరు ఎప్పుడు ఇంటికి వస్తున్నారు?",
        target_language: "te-IN",
        status: "ok",
      });

    render(<MessageTranslateControl messageId="msg-2" targetLanguage="te-IN" />);

    fireEvent.click(screen.getByRole("button", { name: /Translate message/i }));
    expect(await screen.findByText(/Sarvam Translate timed out/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Retry translation/i }));
    expect(await screen.findByText("మీరు ఎప్పుడు ఇంటికి వస్తున్నారు?")).toBeInTheDocument();
    expect(translateMock).toHaveBeenCalledWith("msg-2", "te-IN");
  });
});
