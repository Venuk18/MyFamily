import { useEffect, useState } from "react";
import { Eye, EyeOff, Flag, Languages, Loader2, RefreshCw } from "lucide-react";
import { reportTranslationFeedback, SUPPORTED_LANGUAGES, translateMessage } from "../lib/api";
import type { TranslateMessageResult } from "../lib/api";
import { MessageListenButton } from "./MessageListenButton";

// Client-side translation cache keyed by `${messageId}:${targetLanguage}`
// Cleared automatically when user signs out via clearClientTranslationCache().
const translationClientCache = new Map<string, TranslateMessageResult>();

export function clearClientTranslationCache() {
  translationClientCache.clear();
}

type MessageTranslateControlProps = {
  messageId: string;
  targetLanguage: string;
  autoTranslate?: boolean;
  speakingLanguage?: string;
  large?: boolean;
  onResult?: (result: TranslateMessageResult | null) => void;
};

export function MessageTranslateControl({
  messageId,
  targetLanguage,
  autoTranslate = false,
  speakingLanguage,
  large = false,
  onResult,
}: MessageTranslateControlProps) {
  const cacheKey = `${messageId}:${targetLanguage}`;
  const cached = translationClientCache.get(cacheKey) ?? null;

  const [status, setStatus] = useState<"idle" | "loading" | "translated" | "error">(
    cached && autoTranslate ? "translated" : "idle",
  );
  const [translation, setTranslation] = useState<TranslateMessageResult | null>(cached);
  const [visible, setVisible] = useState(Boolean(cached && autoTranslate));
  const [error, setError] = useState<string | null>(null);
  const [reported, setReported] = useState(false);

  const targetLabel =
    SUPPORTED_LANGUAGES.find((l) => l.code === targetLanguage)?.label ?? targetLanguage;

  async function handleTranslate() {
    const existing = translationClientCache.get(cacheKey);
    if (existing) {
      setTranslation(existing);
      setVisible(true);
      setStatus("translated");
      onResult?.(existing);
      return;
    }

    setStatus("loading");
    setError(null);
    try {
      const result = await translateMessage(messageId, targetLanguage);
      translationClientCache.set(cacheKey, result);
      setTranslation(result);
      setVisible(true);
      setStatus("translated");
      onResult?.(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Translation failed.");
      setStatus("error");
    }
  }

  useEffect(() => {
    if (autoTranslate && !visible && status === "idle") {
      void handleTranslate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoTranslate, targetLanguage, messageId]);

  function handleHide() {
    setVisible(false);
    setStatus("idle");
  }

  async function handleReport() {
    if (!translation || reported) return;
    try {
      await reportTranslationFeedback(messageId, targetLanguage);
      setReported(true);
    } catch {
      // ignore transient error
    }
  }

  return (
    <div className={`msg-translate-root ${large ? "is-large" : ""}`}>
      <div className="msg-translate-trigger">
        {status === "loading" ? (
          <span className="msg-listen-pill" role="status" aria-live="polite">
            <Loader2 size={12} className="spin" />
            <span>Translating...</span>
          </span>
        ) : visible && translation ? (
          <button
            type="button"
            className="msg-listen-btn"
            aria-label="Hide translation"
            onClick={handleHide}
          >
            <EyeOff size={12} /> Show original
          </button>
        ) : status === "error" ? (
          <div className="msg-listen-error" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="msg-listen-btn"
              aria-label="Retry translation"
              onClick={() => void handleTranslate()}
            >
              <RefreshCw size={12} /> Retry
            </button>
          </div>
        ) : translation && translation.target_language === targetLanguage ? (
          <button
            type="button"
            className="msg-listen-btn"
            aria-label="Show translation"
            onClick={() => {
              setVisible(true);
              setStatus("translated");
            }}
          >
            <Eye size={12} /> Show translation
          </button>
        ) : (
          <button
            type="button"
            className={`msg-listen-btn ${large ? "is-large-btn" : ""}`}
            aria-label="Translate message"
            title={`Translate to ${targetLabel}`}
            onClick={() => void handleTranslate()}
          >
            <Languages size={large ? 16 : 13} /> Translate
          </button>
        )}
      </div>

      {visible && translation && (
        <div className="msg-translate-box" aria-label="Translated message">
          <div className="msg-translate-header">
            <span>
              Translated ({translation.original_language} → {targetLabel})
            </span>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <MessageListenButton
                messageId={`tr-${messageId}-${targetLanguage}`}
                text={translation.translated_text}
                languageCode={speakingLanguage || targetLanguage}
                useArbitraryText
                large={large}
              />
              <button
                type="button"
                className="mf-tr-flag-btn"
                title={reported ? "Feedback noted" : "Report inaccurate translation"}
                aria-label="Report translation"
                disabled={reported}
                onClick={() => void handleReport()}
              >
                <Flag size={11} />
              </button>
            </div>
          </div>
          <p className={`msg-translate-text ${large ? "is-large-text" : ""}`}>
            {translation.translated_text}
          </p>
        </div>
      )}
    </div>
  );
}
