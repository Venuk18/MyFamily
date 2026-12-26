import { create } from "zustand";
import { synthesizeMessageAudio } from "../lib/api";

export type TtsStatus = "idle" | "loading" | "playing" | "paused" | "completed" | "error";

type TtsPlayerState = {
  activeMessageId: string | null;
  status: TtsStatus;
  error: string | null;
  audioElement: HTMLAudioElement | null;
  objectUrl: string | null;
  playMessage: (messageId: string, text: string, languageCode?: string) => Promise<void>;
  pause: () => void;
  resume: () => Promise<void>;
  stop: () => void;
};

function cleanupAudio(audio: HTMLAudioElement | null, url: string | null) {
  if (audio) {
    audio.pause();
    audio.onended = null;
    audio.onerror = null;
    audio.src = "";
  }
  if (url) {
    URL.revokeObjectURL(url);
  }
}

export const useTtsPlayerStore = create<TtsPlayerState>((set, get) => ({
  activeMessageId: null,
  status: "idle",
  error: null,
  audioElement: null,
  objectUrl: null,

  playMessage: async (messageId, text, languageCode) => {
    const prev = get();
    cleanupAudio(prev.audioElement, prev.objectUrl);

    set({
      activeMessageId: messageId,
      status: "loading",
      error: null,
      audioElement: null,
      objectUrl: null,
    });

    try {
      const { blob } = await synthesizeMessageAudio(messageId, text, languageCode);

      // If another message was clicked while this request was in flight, abort playing stale audio
      if (get().activeMessageId !== messageId) {
        return;
      }

      const objectUrl = URL.createObjectURL(blob);
      const audio = new Audio(objectUrl);

      audio.onended = () => {
        if (get().activeMessageId === messageId) {
          set({ status: "completed" });
        }
      };

      audio.onerror = () => {
        if (get().activeMessageId === messageId) {
          set({ status: "error", error: "Could not play audio in this browser." });
        }
      };

      set({ audioElement: audio, objectUrl, status: "playing" });
      await audio.play();
    } catch (err) {
      if (get().activeMessageId === messageId) {
        set({
          status: "error",
          error: err instanceof Error ? err.message : "Could not generate speech.",
        });
      }
    }
  },

  pause: () => {
    const { audioElement, status } = get();
    if (audioElement && status === "playing") {
      audioElement.pause();
      set({ status: "paused" });
    }
  },

  resume: async () => {
    const { audioElement, status, activeMessageId } = get();
    if (audioElement && (status === "paused" || status === "completed")) {
      if (status === "completed") {
        audioElement.currentTime = 0;
      }
      set({ status: "playing" });
      try {
        await audioElement.play();
      } catch (err) {
        if (get().activeMessageId === activeMessageId) {
          set({
            status: "error",
            error: err instanceof Error ? err.message : "Playback failed.",
          });
        }
      }
    }
  },

  stop: () => {
    const { audioElement, objectUrl } = get();
    cleanupAudio(audioElement, objectUrl);
    set({
      activeMessageId: null,
      status: "idle",
      error: null,
      audioElement: null,
      objectUrl: null,
    });
  },
}));
