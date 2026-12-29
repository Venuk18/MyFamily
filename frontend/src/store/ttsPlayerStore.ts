import { create } from "zustand";
import { synthesizeArbitraryTextAudio, synthesizeMessageAudio } from "../lib/api";

export type TtsStatus = "idle" | "loading" | "playing" | "paused" | "completed" | "error";
export type PlaybackSpeed = 0.75 | 1 | 1.25;

const SPEED_STORAGE_KEY = "myfamily.ttsSpeed";

function readInitialSpeed(): PlaybackSpeed {
  try {
    const raw = Number(localStorage.getItem(SPEED_STORAGE_KEY));
    if (raw === 0.75 || raw === 1 || raw === 1.25) return raw;
  } catch {
    // ignore storage errors
  }
  return 1;
}

type TtsPlayerState = {
  activeMessageId: string | null;
  status: TtsStatus;
  error: string | null;
  playbackSpeed: PlaybackSpeed;
  lastAudioMode: string | null;
  lastSynthesizedLanguage: string | null;
  inFlightKey: string | null;
  audioElement: HTMLAudioElement | null;
  objectUrl: string | null;
  playMessage: (
    messageId: string,
    text: string,
    languageCode?: string,
    targetLanguage?: string,
  ) => Promise<{ translatedText: string | null; audioMode: string | null } | void>;
  playText: (key: string, text: string, languageCode?: string) => Promise<void>;
  setPlaybackSpeed: (speed: PlaybackSpeed) => void;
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
  playbackSpeed: readInitialSpeed(),
  lastAudioMode: null,
  lastSynthesizedLanguage: null,
  inFlightKey: null,
  audioElement: null,
  objectUrl: null,

  setPlaybackSpeed: (speed) => {
    try {
      localStorage.setItem(SPEED_STORAGE_KEY, String(speed));
    } catch {
      // ignore
    }
    const audio = get().audioElement;
    if (audio) {
      audio.playbackRate = speed;
    }
    set({ playbackSpeed: speed });
  },

  playMessage: async (messageId, text, languageCode, targetLanguage) => {
    const reqKey = targetLanguage ? `${messageId}::${targetLanguage}` : messageId;
    const prev = get();
    // Deduplicate rapid duplicate clicks while the exact same request is already loading
    if (prev.status === "loading" && prev.inFlightKey === reqKey) {
      return;
    }
    cleanupAudio(prev.audioElement, prev.objectUrl);

    set({
      activeMessageId: messageId,
      inFlightKey: reqKey,
      status: "loading",
      error: null,
      lastAudioMode: null,
      lastSynthesizedLanguage: null,
      audioElement: null,
      objectUrl: null,
    });

    try {
      const { blob, detectedLanguage, audioMode, translatedText } = await synthesizeMessageAudio(
        messageId,
        text,
        languageCode,
        targetLanguage,
      );

      if (get().activeMessageId !== messageId || get().inFlightKey !== reqKey) {
        return;
      }

      const objectUrl = URL.createObjectURL(blob);
      const audio = new Audio(objectUrl);
      audio.playbackRate = get().playbackSpeed;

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

      set({
        audioElement: audio,
        objectUrl,
        status: "playing",
        inFlightKey: null,
        lastAudioMode: audioMode,
        lastSynthesizedLanguage: detectedLanguage,
      });
      await audio.play();
      return { translatedText, audioMode };
    } catch (err) {
      if (get().activeMessageId === messageId && get().inFlightKey === reqKey) {
        set({
          status: "error",
          inFlightKey: null,
          error: err instanceof Error ? err.message : "Could not generate speech.",
        });
      }
    }
  },

  playText: async (key, text, languageCode) => {
    const prev = get();
    if (prev.status === "loading" && prev.inFlightKey === key) {
      return;
    }
    cleanupAudio(prev.audioElement, prev.objectUrl);

    set({
      activeMessageId: key,
      inFlightKey: key,
      status: "loading",
      error: null,
      lastAudioMode: "translated",
      lastSynthesizedLanguage: languageCode ?? null,
      audioElement: null,
      objectUrl: null,
    });

    try {
      const { blob, detectedLanguage } = await synthesizeArbitraryTextAudio(text, languageCode, key);
      if (get().activeMessageId !== key || get().inFlightKey !== key) {
        return;
      }

      const objectUrl = URL.createObjectURL(blob);
      const audio = new Audio(objectUrl);
      audio.playbackRate = get().playbackSpeed;

      audio.onended = () => {
        if (get().activeMessageId === key) {
          set({ status: "completed" });
        }
      };
      audio.onerror = () => {
        if (get().activeMessageId === key) {
          set({ status: "error", error: "Could not play audio in this browser." });
        }
      };

      set({
        audioElement: audio,
        objectUrl,
        status: "playing",
        inFlightKey: null,
        lastSynthesizedLanguage: detectedLanguage ?? languageCode ?? null,
      });
      await audio.play();
    } catch (err) {
      if (get().activeMessageId === key && get().inFlightKey === key) {
        set({
          status: "error",
          inFlightKey: null,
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
    const { audioElement, status, activeMessageId, playbackSpeed } = get();
    if (audioElement && (status === "paused" || status === "completed")) {
      if (status === "completed") {
        audioElement.currentTime = 0;
      }
      audioElement.playbackRate = playbackSpeed;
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
      inFlightKey: null,
      status: "idle",
      error: null,
      lastAudioMode: null,
      lastSynthesizedLanguage: null,
      audioElement: null,
      objectUrl: null,
    });
  },
}));
