import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Check, Loader2, RefreshCw, WifiOff } from "lucide-react";
import {
  getMyProfile,
  getProactiveHomeBrief,
  getUpcomingOccasions,
  listConversationMessages,
  listFamilies,
  listFamilyActivities,
  listMyConversations,
} from "../lib/api";
import type { ConversationRecord, Family, Profile } from "../lib/api";

export const PRELOAD_SESSION_KEY = "myfamily_preloaded_user";

type StageStatus = "pending" | "loading" | "done" | "error";

type PreloadStage = {
  id: "spaces" | "messages" | "companion";
  label: string;
  status: StageStatus;
};

type LoginPreloadScreenProps = {
  userId: string;
  fallbackName: string;
  onComplete: () => void;
};

function withTimeout<T>(promise: Promise<T>, ms = 8000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("Request timed out")), ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export function LoginPreloadScreen({
  userId,
  fallbackName,
  onComplete,
}: LoginPreloadScreenProps) {
  const queryClient = useQueryClient();
  const [greetingName, setGreetingName] = useState(fallbackName);
  const [stages, setStages] = useState<PreloadStage[]>([
    { id: "spaces", label: "Connecting your family spaces…", status: "loading" },
    { id: "messages", label: "Checking your messages…", status: "pending" },
    { id: "companion", label: "Preparing your AI companion…", status: "pending" },
  ]);
  const [progress, setProgress] = useState(12);
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );
  const [failedNote, setFailedNote] = useState<string | null>(null);
  const [readyMessage, setReadyMessage] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);
  const runIdRef = useRef(0);
  const completedRef = useRef(false);

  const finishPreload = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    try {
      sessionStorage.setItem(PRELOAD_SESSION_KEY, userId);
    } catch {
      // ignore storage errors
    }
    setFadingOut(true);
    window.setTimeout(() => onComplete(), 280);
  }, [userId, onComplete]);

  const setStage = useCallback((id: PreloadStage["id"], status: StageStatus) => {
    setStages((prev) => prev.map((s) => (s.id === id ? { ...s, status } : s)));
  }, []);

  const runPreload = useCallback(async () => {
    const currentRun = ++runIdRef.current;
    completedRef.current = false;
    setFailedNote(null);
    setReadyMessage(false);
    setProgress(12);
    setStages([
      { id: "spaces", label: "Connecting your family spaces…", status: "loading" },
      { id: "messages", label: "Checking your messages…", status: "pending" },
      { id: "companion", label: "Preparing your AI companion…", status: "pending" },
    ]);

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setIsOffline(true);
      setStage("spaces", "error");
      setFailedNote("You appear to be offline. Reconnect or continue with limited access.");
      return;
    }
    setIsOffline(false);

    // Overall safety timer so users are NEVER stuck endlessly on a loading screen
    const safetyTimer = window.setTimeout(() => {
      if (runIdRef.current === currentRun && !completedRef.current) {
        setFailedNote("Some details are taking longer than expected. You can enter now while they finish loading.");
        setProgress(100);
      }
    }, 10_000);

    try {
      // Essential parallel batch: profile, families, and conversations/unread counts
      const [profileRes, familiesRes, convsRes] = await Promise.allSettled([
        withTimeout(
          queryClient.fetchQuery<Profile>({
            queryKey: ["my-profile"],
            queryFn: getMyProfile,
            staleTime: 60_000,
          }),
          8000,
        ),
        withTimeout(
          queryClient.fetchQuery<Family[]>({
            queryKey: ["families"],
            queryFn: listFamilies,
            staleTime: 60_000,
          }),
          8000,
        ),
        withTimeout(
          queryClient.fetchQuery<ConversationRecord[]>({
            queryKey: ["real-conversations"],
            queryFn: listMyConversations,
            staleTime: 60_000,
          }),
          8000,
        ),
      ]);

      if (runIdRef.current !== currentRun) return;

      let loadedProfile: Profile | undefined;
      if (profileRes.status === "fulfilled") {
        loadedProfile = profileRes.value;
        const first = loadedProfile.full_name?.trim().split(/\s+/)[0];
        if (first) setGreetingName(first);
      }

      const families = familiesRes.status === "fulfilled" ? familiesRes.value : [];
      const convs = convsRes.status === "fulfilled" ? convsRes.value : [];
      const hadEssentialError =
        profileRes.status === "rejected" ||
        familiesRes.status === "rejected" ||
        convsRes.status === "rejected";

      setStage("spaces", familiesRes.status === "fulfilled" ? "done" : "error");
      setStage("messages", convsRes.status === "fulfilled" ? "loading" : "error");
      setProgress(54);

      // Prefetch first page of top 2 recent conversations concurrently
      const topConvs = [...convs]
        .sort((a, b) => (b.unread_count - a.unread_count))
        .slice(0, 2);

      const primaryFam = families[0] ?? null;
      const prefLang = loadedProfile?.preferred_language ?? "en-IN";

      setStage("companion", "loading");

      const enrichmentTasks: Promise<unknown>[] = [
        ...topConvs.map((c) =>
          withTimeout(
            queryClient.prefetchQuery({
              queryKey: ["real-messages", c.id],
              queryFn: () => listConversationMessages(c.id, 40),
              staleTime: 60_000,
            }),
            7000,
          ),
        ),
      ];

      if (primaryFam) {
        enrichmentTasks.push(
          withTimeout(
            queryClient.prefetchQuery({
              queryKey: ["family-activities", primaryFam.id],
              queryFn: () => listFamilyActivities(primaryFam.id),
              staleTime: 60_000,
            }),
            7000,
          ),
          withTimeout(
            queryClient.prefetchQuery({
              queryKey: ["upcoming-occasions", primaryFam.id, prefLang],
              queryFn: () => getUpcomingOccasions(primaryFam.id, { daysAhead: 60, language: prefLang }),
              staleTime: 5 * 60_000,
            }),
            7000,
          ),
          withTimeout(
            queryClient.prefetchQuery({
              queryKey: ["proactive-home-brief"],
              queryFn: () => getProactiveHomeBrief(),
              staleTime: 5 * 60_000,
            }),
            7000,
          ),
        );
      }

      await Promise.allSettled(enrichmentTasks);
      if (runIdRef.current !== currentRun) return;

      setStage("messages", convsRes.status === "fulfilled" ? "done" : "error");
      setStage("companion", "done");
      setProgress(100);

      if (hadEssentialError) {
        setFailedNote("Some family details couldn't load yet. You can retry or continue now.");
        return;
      }

      setReadyMessage(true);
      window.setTimeout(() => {
        if (runIdRef.current === currentRun) finishPreload();
      }, 320);
    } finally {
      window.clearTimeout(safetyTimer);
    }
  }, [queryClient, setStage, finishPreload]);

  useEffect(() => {
    void runPreload();
    return () => {
      runIdRef.current += 1;
    };
  }, [runPreload]);

  const activeStageLabel =
    stages.find((s) => s.status === "loading")?.label ??
    stages.find((s) => s.status === "pending")?.label ??
    "Loading my family…";

  return (
    <div
      className={`mf-heartbeat-loader ${fadingOut ? "is-done" : ""}`}
      role="status"
      aria-live="polite"
      aria-label="Preparing your family space"
    >
      <svg className="mf-hb-heart" viewBox="0 0 24 22" aria-hidden="true">
        <path d="M12 21C5 16 1 12 1 7a5.5 5.5 0 0 1 11-1 5.5 5.5 0 0 1 11 1c0 5-4 9-11 14z" />
      </svg>

      <svg className="mf-hb-pulse" viewBox="0 0 300 80" aria-hidden="true">
        <path
          pathLength="100"
          d="M0 45H80l12-12 12 12h16l10 18 16-55 16 67 10-30h25l14-15 16 15h73"
        />
      </svg>

      <div className="mf-hb-copy">
        <h1 className="mf-hb-title">
          {readyMessage ? "Your family space is ready!" : `Welcome back, ${greetingName}!`}
        </h1>
        <p className="mf-hb-status">
          {isOffline
            ? "Waiting for an internet connection…"
            : readyMessage
              ? "Welcome home. This is where our story lives."
              : activeStageLabel}
        </p>
      </div>

      <div className="mf-hb-progress" aria-hidden="true">
        <div className="mf-hb-progress-bar" style={{ width: `${progress}%` }} />
      </div>

      <ul className="mf-hb-stages">
        {stages.map((st) => (
          <li key={st.id} className={`mf-hb-stage is-${st.status}`}>
            <span className="mf-hb-stage-icon" aria-hidden="true">
              {st.status === "done" ? (
                <Check size={12} />
              ) : st.status === "loading" ? (
                <Loader2 size={12} className="spin" />
              ) : st.status === "error" ? (
                <AlertCircle size={12} />
              ) : (
                <span className="mf-hb-dot" />
              )}
            </span>
            <span>{st.label}</span>
          </li>
        ))}
      </ul>

      {failedNote && (
        <div className="mf-hb-error" role="alert">
          <div className="mf-hb-error-copy">
            {isOffline ? <WifiOff size={15} /> : <AlertCircle size={15} />}
            <span>{failedNote}</span>
          </div>
          <div className="mf-hb-error-actions">
            <button type="button" className="mf-hb-btn-outline" onClick={() => void runPreload()}>
              <RefreshCw size={14} /> Retry
            </button>
            <button type="button" className="mf-hb-btn-solid" onClick={finishPreload}>
              Continue to MyFamily
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
