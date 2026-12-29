import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, RefreshCw, Square, X } from "lucide-react";
import { transcribeVoice } from "../lib/api";

const MAX_RECORDING_SECONDS = 30;

const PREFERRED_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
  "audio/mp4",
  "audio/wav",
];

function pickSupportedMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return undefined;
  }
  return PREFERRED_MIME_TYPES.find((mime) => MediaRecorder.isTypeSupported(mime));
}

type VoiceMicRecorderProps = {
  disabled?: boolean;
  preferredLanguage?: string;
  large?: boolean;
  onTranscribed: (text: string, detectedLanguage?: string | null) => void;
  onStatusChange?: (status: "idle" | "recording" | "transcribing") => void;
};

export function VoiceMicRecorder({
  disabled = false,
  preferredLanguage,
  large = false,
  onTranscribed,
  onStatusChange,
}: VoiceMicRecorderProps) {
  const [status, setStatus] = useState<"idle" | "recording" | "transcribing">("idle");
  const [completedFlash, setCompletedFlash] = useState(false);

  useEffect(() => {
    onStatusChange?.(status);
  }, [status, onStatusChange]);
  const [durationSec, setDurationSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [failedRecording, setFailedRecording] = useState<{ blob: Blob; duration: number } | null>(
    null,
  );

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const durationRef = useRef(0);
  const mountedRef = useRef(false);

  useEffect(() => {
    durationRef.current = durationSec;
  }, [durationSec]);

  useEffect(() => {
    if (status !== "recording") return;
    const timer = window.setInterval(() => {
      setDurationSec((prev) => {
        const next = prev + 1;
        if (next >= MAX_RECORDING_SECONDS) {
          mediaRecorderRef.current?.stop();
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const recorder = mediaRecorderRef.current;
      if (recorder) {
        recorder.onstop = null;
        recorder.ondataavailable = null;
        recorder.onerror = null;
        if (recorder.state === "recording") recorder.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  function stopTracks() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  async function uploadAndTranscribe(blob: Blob, recordedDuration: number) {
    setStatus("transcribing");
    setError(null);
    try {
      const result = await transcribeVoice(blob, recordedDuration, preferredLanguage || "unknown");
      setFailedRecording(null);
      setCompletedFlash(true);
      window.setTimeout(() => setCompletedFlash(false), 1800);
      onTranscribed(result.transcribed_text, result.detected_language);
    } catch (err) {
      setFailedRecording({ blob, duration: recordedDuration });
      setError(err instanceof Error ? err.message : "Could not transcribe voice recording.");
    } finally {
      setStatus("idle");
    }
  }

  async function handleStartRecording() {
    if (disabled || status !== "idle") return;
    setError(null);
    setFailedRecording(null);

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Voice recording is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;

      const mimeType = pickSupportedMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      cancelledRef.current = false;
      setDurationSec(0);

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        stopTracks();
        setStatus("idle");
        setError("Audio recording failed. Please try again.");
      };

      recorder.onstop = () => {
        stopTracks();
        const wasCancelled = cancelledRef.current;
        const recordedDuration = Math.max(1, durationRef.current);
        const blobType = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: blobType });
        chunksRef.current = [];

        if (wasCancelled) {
          setStatus("idle");
          setDurationSec(0);
          return;
        }

        if (blob.size === 0) {
          setStatus("idle");
          setError("No audio was captured. Please try again.");
          return;
        }

        void uploadAndTranscribe(blob, recordedDuration);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setStatus("recording");
    } catch (err) {
      stopTracks();
      setStatus("idle");
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setError("Microphone permission was denied. Please allow microphone access to speak.");
      } else {
        setError(err instanceof Error ? err.message : "Could not access microphone.");
      }
    }
  }

  function handleStopRecording() {
    if (status !== "recording" || !mediaRecorderRef.current) return;
    cancelledRef.current = false;
    mediaRecorderRef.current.stop();
  }

  function handleCancelRecording() {
    if (status !== "recording" || !mediaRecorderRef.current) return;
    cancelledRef.current = true;
    mediaRecorderRef.current.stop();
  }

  const formattedTime = `0:${String(durationSec).padStart(2, "0")}`;

  return (
    <div className="voice-stt-wrap">
      {status === "recording" ? (
        <div className="voice-recording-bar" role="status" aria-live="polite">
          <span className="voice-pulse-dot" aria-hidden="true" />
          <span className="voice-timer">{formattedTime}</span>
          <button
            type="button"
            className="icon-button recording-active"
            aria-label="Stop recording"
            title="Stop and transcribe"
            onClick={handleStopRecording}
          >
            <Square size={14} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Cancel recording"
            title="Cancel recording"
            onClick={handleCancelRecording}
          >
            <X size={15} />
          </button>
        </div>
      ) : status === "transcribing" ? (
        <div className="voice-transcribing-pill" role="status" aria-live="polite">
          <Loader2 size={15} className="spin" />
          <span>Transcribing...</span>
        </div>
      ) : (
        <button
          type="button"
          className={`icon-button voice-mic-btn ${large ? "is-large-mic" : ""} ${completedFlash ? "is-done" : ""}`}
          aria-label={completedFlash ? "Voice transcribed. Speak again" : "Speak message"}
          title={completedFlash ? "Done — review text before sending" : "Speak message (Speech to Text)"}
          disabled={disabled}
          onClick={handleStartRecording}
        >
          <Mic size={large ? 22 : 19} strokeWidth={2.2} aria-hidden="true" />
        </button>
      )}

      {error && (
        <div className="voice-error-popover" role="alert">
          <span>{error}</span>
          {failedRecording && (
            <button
              type="button"
              className="button button-outline retry-btn"
              onClick={() => void uploadAndTranscribe(failedRecording.blob, failedRecording.duration)}
            >
              <RefreshCw size={12} /> Retry
            </button>
          )}
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss voice error"
            onClick={() => {
              setError(null);
              setFailedRecording(null);
            }}
          >
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}
