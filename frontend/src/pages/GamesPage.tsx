import { lazy, Suspense, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  BookOpen,
  Brain,
  Compass,
  Lightbulb,
  MessagesSquare,
  Timer,
  Users,
  Check,
  Clock,
  Crown,
  Gamepad2,
  Loader2,
  LogOut,
  Pause,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Trophy,
  UsersRound,
  X,
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
  advanceGameRound,
  cancelGameSession,
  createGameSession,
  generateGamePreview,
  getGameSession,
  leaveGameSession,
  rematchGameSession,
  listFamilies,
  listFamilyMembers,
  listGameSessions,
  respondToGame,
  revealGameAnswer,
  setGamePlayerReady,
  startGameSession,
  spinGameWheel,
  submitGameAnswer,
  togglePauseGame,
} from "../lib/api";
import type { GameDifficulty, GeneratedGamePreview, HostPersonality } from "../lib/api";
import { supabase } from "../lib/supabase";
import { PageSkeleton } from "../components/Skeleton";
import { useUiStore } from "../uiStore";

const RockPaperScissors3DRoom = lazy(() => import("../components/games/RockPaperScissors3DRoom").then(m => ({ default: m.RockPaperScissors3DRoom })));
const SpinWheel3DRoom = lazy(() => import("../components/games/SpinWheel3DRoom").then(m => ({ default: m.SpinWheel3DRoom })));
const GameScene3D = lazy(() => import("../components/games/GameScene3D").then(m => ({ default: m.GameScene3D })));

const GAME_CATEGORIES = [
  { value: "bonding_game", label: "Bonding Game", tagline: "Personal & warm group trivia" },
  { value: "quick_game", label: "Quick Game", tagline: "Fast 10-min lightning rounds" },
  { value: "party_game", label: "Party & Icebreaker", tagline: "Votes, nominations & laughs" },
  { value: "creative_game", label: "Creative Challenge", tagline: "Pitches, slogans & twists" },
  { value: "word_memory_game", label: "Word, Riddle & Memory", tagline: "Puzzles & shared memories" },
  { value: "strategy_prediction_game", label: "Strategy & Prediction", tagline: "Guess what the group picks" },
  { value: "team_game", label: "Team Challenge", tagline: "Collaborative group rounds" },
];

const CATEGORY_ICONS = [Users, Timer, MessagesSquare, Lightbulb, Brain, Compass, UsersRound];

const HOST_PERSONALITIES: { value: HostPersonality; label: string; tagline: string }[] = [
  { value: "energetic", label: "Energetic Host", tagline: "High-energy cheers" },
  { value: "funny", label: "Funny & Playful", tagline: "Light jokes & warmth" },
  { value: "calm", label: "Calm & Family-Friendly", tagline: "Gentle pacing" },
  { value: "competitive", label: "Competitive Quizmaster", tagline: "Scoreboard drama" },
  { value: "mystery", label: "Mystery Host", tagline: "Twists & reveals" },
  { value: "storytelling", label: "Storyteller Host", tagline: "Narrative rounds" },
];

function playerInitials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function GamesPage() {
  const { user } = useAuth();
  const { sessionId } = useParams<{ sessionId?: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const activeFamilyId = useUiStore((s) => s.activeFamilyId);
  const setActiveFamilyId = useUiStore((s) => s.setActiveFamilyId);

  const [category, setCategory] = useState("bonding_game");
  const [difficulty, setDifficulty] = useState<GameDifficulty>("easy");
  const [rounds, setRounds] = useState(5);
  const [hostPersonality, setHostPersonality] = useState<HostPersonality>("energetic");
  const [topicHint, setTopicHint] = useState("");
  const [preview, setPreview] = useState<GeneratedGamePreview | null>(null);
  const [previousTitles, setPreviousTitles] = useState<string[]>([]);
  const [invitedIds, setInvitedIds] = useState<string[]>([]);
  const [textAnswer, setTextAnswer] = useState("");
  const [localTimer, setLocalTimer] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [createKey, setCreateKey] = useState(() => `game-${Date.now()}`);
  const [activeSoloRoom, setActiveSoloRoom] = useState<"rps" | "spin" | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [syncState, setSyncState] = useState<"connecting" | "live" | "reconnecting">("connecting");
  const prefersReduced = useReducedMotion();

  const launchPresetRoomMutation = useMutation({
    mutationFn: (room: "rps" | "spin") => {
      const others = (membersQuery.data ?? []).filter((m) => m.user_id !== user?.id).map((m) => m.user_id);
      if (room === "rps") {
        return createGameSession({
          family_id: familyId!,
          title: "3D Rock-Paper-Scissors Arena",
          description: "Pick Rock, Paper, or Scissors in secret and clash in 3D!",
          category: "quick_game",
          game_type: "rock_paper_scissors",
          difficulty: "easy",
          estimated_duration_minutes: 5,
          host_personality: hostPersonality,
          instructions: ["Lock in Rock, Paper, or Scissors before the reveal."],
          rules: ["Rock beats Scissors, Paper beats Rock, Scissors beats Paper."],
          questions: [1, 2, 3].map((r) => ({
            round_number: r,
            prompt: `Round ${r}: Choose your 3D hand!`,
            response_type: "voting",
            options: ["Rock", "Paper", "Scissors"],
            explanation: "3D Rock-Paper-Scissors Showdown!",
            points: 100,
            time_limit_seconds: 25,
          })),
          invited_user_ids: others,
          min_players: 2,
          idempotency_key: `rps-${Date.now()}`,
        });
      }
      return createGameSession({
        family_id: familyId!,
        title: "3D Mystery Spin Wheel Room",
        description: "Spin the 3D wheel and complete playful challenges together!",
        category: "party_game",
        game_type: "spin_wheel_challenge",
        difficulty: "easy",
        estimated_duration_minutes: 10,
        host_personality: hostPersonality,
        instructions: ["Spin the 3D wheel, then submit your response."],
        rules: ["Every creative response earns points!"],
        questions: [
          {
            round_number: 1,
            prompt: "Spin the wheel and share a 1-sentence funny memory from this year!",
            response_type: "creative_response",
            options: [],
            explanation: "Great story!",
            points: 100,
            time_limit_seconds: 45,
          },
          {
            round_number: 2,
            prompt: "Spin again! Pitch a theme for this weekend's hangout.",
            response_type: "creative_response",
            options: [],
            explanation: "Awesome hangout pitch!",
            points: 100,
            time_limit_seconds: 45,
          },
          {
            round_number: 3,
            prompt: "Final spin! Give a quick shoutout to someone in the group.",
            response_type: "creative_response",
            options: [],
            explanation: "Heartwarming shoutout!",
            points: 120,
            time_limit_seconds: 45,
          },
        ],
        invited_user_ids: others,
        min_players: 2,
        idempotency_key: `spin-${Date.now()}`,
      });
    },
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ["game-sessions", familyId] });
      navigate(`/games/${created.id}`);
    },
    onError: (err) => {
      setFeedback({ type: "error", text: err instanceof Error ? err.message : "Could not create 3D room." });
    },
  });

  const familiesQuery = useQuery({ queryKey: ["families"], queryFn: listFamilies });
  const families = familiesQuery.data ?? [];
  const selectedFamily = families.find((f) => f.id === activeFamilyId) ?? families[0] ?? null;
  const familyId = selectedFamily?.id ?? null;

  useEffect(() => {
    if (selectedFamily && selectedFamily.id !== activeFamilyId) {
      setActiveFamilyId(selectedFamily.id);
    }
  }, [selectedFamily, activeFamilyId, setActiveFamilyId]);

  const membersQuery = useQuery({
    queryKey: ["family-members", familyId],
    queryFn: () => listFamilyMembers(familyId!),
    enabled: Boolean(familyId),
  });

  const sessionsQuery = useQuery({
    queryKey: ["game-sessions", familyId],
    queryFn: () => listGameSessions(familyId!),
    enabled: Boolean(familyId) && !sessionId,
  });

  const sessionDetailQuery = useQuery({
    queryKey: ["game-session", sessionId],
    queryFn: () => getGameSession(sessionId!),
    enabled: Boolean(sessionId),
    refetchInterval: query => query.state.data?.status === "active" ? 5000 : query.state.data?.status === "lobby" ? 10000 : false,
    refetchOnReconnect: true,
  });

  // Supabase Realtime synchronization for active game room
  useEffect(() => {
    if (!supabase || !sessionId) return;
    const channel = supabase
      .channel(`game-room-${sessionId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "game_sessions", filter: `id=eq.${sessionId}` },
        () => queryClient.invalidateQueries({ queryKey: ["game-session", sessionId] }),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "game_session_players", filter: `session_id=eq.${sessionId}` },
        () => queryClient.invalidateQueries({ queryKey: ["game-session", sessionId] }),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "game_answers", filter: `session_id=eq.${sessionId}` },
        () => queryClient.invalidateQueries({ queryKey: ["game-session", sessionId] }),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "game_scores", filter: `session_id=eq.${sessionId}` },
        () => queryClient.invalidateQueries({ queryKey: ["game-session", sessionId] }),
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") setSyncState("live");
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") setSyncState("reconnecting");
        else setSyncState("connecting");
      });

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [sessionId, queryClient]);

  const generateMutation = useMutation({
    mutationFn: (opts?: { requireDifferent?: boolean }) =>
      generateGamePreview({
        family_id: familyId!,
        category,
        difficulty,
        rounds,
        topic_hint: topicHint.trim() || null,
        avoid_titles: previousTitles,
        require_different_mechanic: opts?.requireDifferent ?? false,
        host_personality: hostPersonality,
      }),
    onSuccess: (data) => {
      setFeedback(null);
      setPreview(data);
      setPreviousTitles((prev) => (prev.includes(data.title) ? prev : [...prev, data.title].slice(-6)));
      const others = (membersQuery.data ?? []).filter((m) => m.user_id !== user?.id).map((m) => m.user_id);
      setInvitedIds(others);
    },
    onError: (err) => {
      setFeedback({ type: "error", text: err instanceof Error ? err.message : "Could not generate game." });
    },
  });

  const createSessionMutation = useMutation({
    mutationFn: () =>
      createGameSession({
        family_id: preview!.family_id,
        title: preview!.title,
        description: preview!.description,
        category: preview!.category,
        game_type: preview!.game_type,
        difficulty: preview!.difficulty,
        estimated_duration_minutes: preview!.estimated_duration_minutes,
        max_participants: preview!.max_participants,
        participation_modes: preview!.participation_modes,
        objective: preview!.objective,
        winning_conditions: preview!.winning_conditions,
        scoring_model: preview!.scoring_model,
        materials: preview!.materials,
        host_personality: preview!.host_personality ?? hostPersonality,
        instructions: preview!.instructions,
        rules: preview!.rules,
        questions: preview!.questions,
        invited_user_ids: invitedIds,
        min_players: 2,
        idempotency_key: createKey,
      }),
    onSuccess: async (created) => {
      setPreview(null);
      setCreateKey(`game-${Date.now()}`);
      await queryClient.invalidateQueries({ queryKey: ["game-sessions", familyId] });
      navigate(`/games/${created.id}`);
    },
    onError: (err) => {
      setFeedback({ type: "error", text: err instanceof Error ? err.message : "Could not create game." });
    },
  });

  const respondMutation = useMutation({
    mutationFn: ({ sid, action }: { sid: string; action: "join" | "decline" }) => respondToGame(sid, action, true),
    onSuccess: (updated) => {
      queryClient.setQueryData(["game-session", updated.id], updated);
      queryClient.invalidateQueries({ queryKey: ["game-sessions", familyId] });
    },
  });

  const leaveMutation = useMutation({
    mutationFn: (sid: string) => leaveGameSession(sid),
    onSuccess: (updated) => {
      queryClient.setQueryData(["game-session", updated.id], updated);
      queryClient.invalidateQueries({ queryKey: ["game-sessions", familyId] });
      setFeedback({ type: "success", text: "You left the game lobby." });
    },
    onError: (err) => setFeedback({ type: "error", text: err instanceof Error ? err.message : "Could not leave game." }),
  });

  const pauseMutation = useMutation({
    mutationFn: ({ sid, paused }: { sid: string; paused?: boolean }) => togglePauseGame(sid, paused),
    onSuccess: (updated) => queryClient.setQueryData(["game-session", updated.id], updated),
    onError: (err) => setFeedback({ type: "error", text: err instanceof Error ? err.message : "Could not toggle pause." }),
  });

  const readyMutation = useMutation({
    mutationFn: ({ sid, isReady }: { sid: string; isReady: boolean }) => setGamePlayerReady(sid, isReady),
    onSuccess: (updated) => queryClient.setQueryData(["game-session", updated.id], updated),
  });

  const startMutation = useMutation({
    mutationFn: (sid: string) => startGameSession(sid),
    onSuccess: (updated) => {
      queryClient.setQueryData(["game-session", updated.id], updated);
      if (!prefersReduced) {
        setCountdown(3);
      }
    },
    onError: (err) => setFeedback({ type: "error", text: err instanceof Error ? err.message : "Cannot start game." }),
  });

  const rematchMutation = useMutation({
    mutationFn: (sid: string) => rematchGameSession(sid),
    onSuccess: async (fresh) => {
      await queryClient.invalidateQueries({ queryKey: ["game-sessions", familyId] });
      navigate(`/games/${fresh.id}`);
    },
    onError: (err) => setFeedback({ type: "error", text: err instanceof Error ? err.message : "Could not start rematch." }),
  });

  useEffect(() => {
    if (countdown === null || countdown <= 0) {
      if (countdown === 0) setCountdown(null);
      return;
    }
    const timer = window.setTimeout(() => setCountdown((c) => (c !== null ? c - 1 : null)), 850);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  const answerMutation = useMutation({
    mutationFn: ({
      sid,
      qid,
      idx,
      text,
      targetUserId,
    }: {
      sid: string;
      qid: string;
      idx?: number | null;
      text?: string | null;
      targetUserId?: string | null;
    }) =>
      submitGameAnswer(sid, qid, {
        selected_option_index: idx ?? null,
        response_text: text ?? null,
        target_user_id: targetUserId ?? null,
      }),
    onSuccess: (updated) => {
      setTextAnswer("");
      queryClient.setQueryData(["game-session", updated.id], updated);
    },
    onError: (err) => setFeedback({ type: "error", text: err instanceof Error ? err.message : "Could not submit answer." }),
  });

  const spinMutation = useMutation({
    mutationFn: ({ sid, qid }: { sid: string; qid: string }) => spinGameWheel(sid, qid),
    onSuccess: (updated) => queryClient.setQueryData(["game-session", updated.id], updated),
    onError: (err) => setFeedback({ type: "error", text: err instanceof Error ? err.message : "Could not spin the wheel." }),
  });

  const revealMutation = useMutation({
    mutationFn: (sid: string) => revealGameAnswer(sid),
    onSuccess: (updated) => queryClient.setQueryData(["game-session", updated.id], updated),
  });

  const nextMutation = useMutation({
    mutationFn: (sid: string) => advanceGameRound(sid),
    onSuccess: (updated) => {
      setTextAnswer("");
      queryClient.setQueryData(["game-session", updated.id], updated);
    },
  });

  const activeGame = sessionDetailQuery.data;

  useEffect(() => {
    if (!activeGame || activeGame.round_phase !== "question") {
      setLocalTimer(null);
      return;
    }
    const base = activeGame.remaining_seconds ?? activeGame.current_question?.time_limit_seconds ?? null;
    setLocalTimer(base);
    if (base === null || activeGame.is_paused) return;
    const handle = window.setInterval(() => {
      setLocalTimer((prev) => (prev !== null && prev > 0 ? prev - 1 : prev));
    }, 1000);
    return () => window.clearInterval(handle);
  }, [activeGame?.id, activeGame?.current_round, activeGame?.round_phase, activeGame?.remaining_seconds, activeGame?.is_paused]);

  const cancelMutation = useMutation({
    mutationFn: (sid: string) => cancelGameSession(sid),
    onSuccess: (updated) => queryClient.setQueryData(["game-session", updated.id], updated),
  });

  if (familiesQuery.isPending) {
    return <PageSkeleton cards={3} />;
  }

  if (!selectedFamily) {
    return (
      <div className="future-page">
        <div className="future-icon"><UsersRound size={25} aria-hidden="true" /></div>
        <span className="eyebrow"><span className="eyebrow-line" /> NO GROUP YET</span>
        <h1>Join or create a group first</h1>
        <p>Multiplayer games are played inside your family or friend groups.</p>
        <div className="form-actions">
          <Link to="/families/new" className="button button-dark">Create a group</Link>
          <Link to="/join" className="button button-outline">Join with invite</Link>
        </div>
      </div>
    );
  }

  // Active Game Room View (/games/:sessionId)
  if (sessionId) {
    if (sessionDetailQuery.isPending) {
      return (
        <div className="status-banner status-info">
          <Loader2 size={16} className="spin" aria-hidden="true" /> Loading game room...
        </div>
      );
    }
    if (sessionDetailQuery.isError || !sessionDetailQuery.data) {
      return (
        <div className="status-banner status-error" role="alert">
          {sessionDetailQuery.error instanceof Error ? sessionDetailQuery.error.message : "Could not load game."}
        </div>
      );
    }

    const game = sessionDetailQuery.data;
    const isHost = game.created_by === user?.id;
    const joinedPlayers = game.players.filter((p) => p.status === "joined");
    const myPlayer = game.players.find((p) => p.user_id === user?.id);
    const canStart = isHost && game.status === "lobby" && joinedPlayers.length >= game.min_players;

    return (
      <div className="games-page">
        <div className="welcome-row">
          <div>
            <button
              type="button"
              className="text-link"
              style={{ background: "none", border: 0, cursor: "pointer", padding: 0, marginBottom: 6, display: "inline-flex", alignItems: "center", gap: 4 }}
              onClick={() => navigate("/games")}
            >
              <ArrowLeft size={14} aria-hidden="true" /> All Games
            </button>
            <h1>{game.title}</h1>
            <p className="welcome-subtitle">
              {game.family_name} · {game.game_type || game.category} · {game.difficulty} · {game.total_rounds} rounds
            </p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {game.session_code && (
              <span className="role-badge role-member" title="Room Code">
                Code: {game.session_code}
              </span>
            )}
            {supabase && (
              <span className={`mf-sync-pill is-${syncState}`} aria-live="polite">
                <span className="mf-sync-dot" aria-hidden="true" />
                {syncState === "live" ? "Live" : syncState === "reconnecting" ? "Reconnecting..." : "Connecting..."}
              </span>
            )}
            <span className={`role-badge role-${game.status === "active" ? "admin" : "owner"}`}>
              {game.is_paused ? "paused" : game.status} · {game.round_phase}
            </span>
          </div>
        </div>

        {game.host_announcement && (
          <div className="status-banner status-info" style={{ marginBottom: 12 }}>
            <Sparkles size={14} aria-hidden="true" /> <strong>AI Host:</strong> {game.host_announcement}
          </div>
        )}

        {feedback && (
          <div className={`status-banner ${feedback.type === "error" ? "status-error" : "status-success"}`} role="alert">
            {feedback.text}
          </div>
        )}

        {countdown !== null && countdown > 0 && (
          <div className="mf-countdown-overlay" role="status" aria-live="assertive">
            <div className="mf-countdown-card">
              <span className="mf-countdown-label">Get ready!</span>
              <strong className="mf-countdown-num">{countdown}</strong>
            </div>
          </div>
        )}

        {game.status === "lobby" && (
          <div className="games-sections game-lobby">
            <section className="panel form-panel">
              <div className="panel-heading">
                <div><h3>Game Lobby</h3></div>
                {game.estimated_duration_minutes && (
                  <span className="muted-copy">~{game.estimated_duration_minutes} min</span>
                )}
              </div>
              <p className="muted-copy" style={{ marginTop: 6 }}>{game.description}</p>
              {game.objective && (
                <p style={{ fontSize: 13, marginTop: 8 }}><strong>Objective:</strong> {game.objective}</p>
              )}
              {game.rules.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <strong style={{ fontSize: 12.5 }}>Rules</strong>
                  <ul className="proposal-workflow">
                    {game.rules.map((r, i) => <li key={i}>{r}</li>)}
                  </ul>
                </div>
              )}
              <div className="form-actions" style={{ marginTop: 14 }}>
                {myPlayer?.status !== "joined" && (
                  <button
                    type="button"
                    className="button button-dark"
                    disabled={respondMutation.isPending}
                    onClick={() => respondMutation.mutate({ sid: game.id, action: "join" })}
                  >
                    <Check size={14} aria-hidden="true" /> Join Game
                  </button>
                )}
                {myPlayer?.status === "pending" && (
                  <button
                    type="button"
                    className="button button-outline"
                    disabled={respondMutation.isPending}
                    onClick={() => respondMutation.mutate({ sid: game.id, action: "decline" })}
                  >
                    <X size={14} aria-hidden="true" /> Decline
                  </button>
                )}
                {myPlayer?.status === "joined" && (
                  <button
                    type="button"
                    className="button button-outline"
                    disabled={readyMutation.isPending}
                    onClick={() => readyMutation.mutate({ sid: game.id, isReady: !myPlayer.is_ready })}
                  >
                    {myPlayer.is_ready ? "Mark Not Ready" : "Mark Ready"}
                  </button>
                )}
                {myPlayer?.status === "joined" && !isHost && (
                  <button
                    type="button"
                    className="button button-outline"
                    disabled={leaveMutation.isPending}
                    onClick={() => leaveMutation.mutate(game.id)}
                  >
                    <LogOut size={14} aria-hidden="true" /> Leave Game
                  </button>
                )}
                {isHost && (
                  <button
                    type="button"
                    className="button button-dark"
                    disabled={!canStart || startMutation.isPending}
                    onClick={() => startMutation.mutate(game.id)}
                  >
                    <Play size={14} aria-hidden="true" /> Start Game ({joinedPlayers.length}/{game.min_players} min)
                  </button>
                )}
                {isHost && (
                  <button
                    type="button"
                    className="button button-outline"
                    disabled={cancelMutation.isPending}
                    onClick={() => cancelMutation.mutate(game.id)}
                  >
                    Cancel Game
                  </button>
                )}
              </div>
            </section>

            <section className="panel form-panel">
              <div className="panel-heading">
                <div><h3>Players ({joinedPlayers.length} joined)</h3></div>
              </div>
              <div className="player-grid">
                {game.players.map((p) => (
                  <div
                    key={p.user_id}
                    className={`player-tile ${p.is_ready ? "player-tile-ready" : ""}`}
                  >
                    <span className="player-avatar" aria-hidden="true">{p.avatar_url ? <img className="game-player-photo" src={p.avatar_url} alt="" /> : playerInitials(p.full_name)}</span>
                    <div className="member-card-copy">
                      <strong>{p.full_name}</strong>
                      <span>{p.status === "joined" ? (p.is_ready ? "Ready to play" : "Joined") : p.status}</span>
                    </div>
                    <span className={`role-badge role-${p.status === "joined" ? "admin" : "member"}`}>
                      {p.status}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {game.status === "active" && game.current_question && (() => {
          const q = game.current_question!;
          const responseType = q.response_type ?? "multiple_choice";
          const alreadyAnswered =
            (game.my_answer_option_index !== null && game.my_answer_option_index !== undefined) ||
            Boolean(game.my_response_text) ||
            Boolean(game.my_target_user_id);
          const isTextMechanic =
            responseType === "creative_response" ||
            responseType === "text_response" ||
            responseType === "sequential_contribution";
          const isNominationMechanic = responseType === "player_nomination";
          const answerDisabled =
            game.round_phase !== "question" ||
            alreadyAnswered ||
            Boolean(game.is_paused) ||
            myPlayer?.status !== "joined" ||
            answerMutation.isPending;

          return (
          <motion.div
            key={`${q.id}-${game.round_phase}`}
            className="games-sections"
            initial={prefersReduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22 }}
          >
            <section className="panel form-panel game-round-card">
              <div className="panel-heading">
                <div>
                  <h3>Round {q.round_number} of {game.total_rounds}</h3>
                  <span className="muted-copy" style={{ fontSize: 12 }}>
                    Mechanic: {responseType.replace(/_/g, " ")}
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {localTimer !== null && game.round_phase === "question" && (
                    <span
                      className={`game-timer ${localTimer <= 8 ? "game-timer-urgent" : ""}`}
                      aria-label="Round timer"
                    >
                      <Clock size={12} aria-hidden="true" /> {localTimer}s
                    </span>
                  )}
                  <span className="role-badge role-owner">{q.points} pts</span>
                </div>
              </div>
              <div className="game-progress-track" aria-label="Game progress">
                <div
                  className="game-progress-fill"
                  style={{ width: `${Math.min(100, Math.round((q.round_number / Math.max(1, game.total_rounds)) * 100))}%` }}
                />
              </div>
              <p className="game-prompt">{game.game_type === "spin_wheel_challenge" ? "Spin the wheel to reveal your shared challenge." : q.prompt}</p>

              {game.game_type !== "spin_wheel_challenge" && game.game_type !== "rock_paper_scissors" && (
                <Suspense fallback={null}>
                  <div className="game-challenge-stage"><GameScene3D kind="quiz" /></div>
                </Suspense>
              )}

              {game.game_type === "spin_wheel_challenge" && (
                <div style={{ marginTop: 12 }}>
                  <Suspense fallback={<div role="status" className="status-banner status-info">Loading wheel...</div>}>
                    <SpinWheel3DRoom key={q.id} mode="multiplayer" wheelIndex={game.wheel_spin_index} wheelSpunAt={game.wheel_spun_at}
                      canSpin={isHost && game.round_phase === "question" && !game.is_paused}
                      busy={spinMutation.isPending}
                      onRequestSpin={() => spinMutation.mutate({ sid: game.id, qid: q.id })} />
                  </Suspense>
                </div>
              )}

              {game.game_type === "rock_paper_scissors" ? (
                <Suspense fallback={<div role="status">Loading arena...</div>}>
                <RockPaperScissors3DRoom
                  mode="multiplayer"
                  selectedIndex={game.my_answer_option_index}
                  disabled={answerDisabled}
                  roundPhase={game.round_phase}
                  revealStartedAt={game.reveal_started_at}
                  roundAnswers={game.round_answers}
                  currentUserId={user?.id}
                  onPickMove={(idx) =>
                    answerMutation.mutate({
                      sid: game.id,
                      qid: q.id,
                      idx,
                    })
                  }
                />
                </Suspense>
              ) : isTextMechanic ? (
                <div style={{ marginTop: 12 }}>
                  <textarea
                    rows={3}
                    className="game-response-input"
                    placeholder="Write your creative response..."
                    value={alreadyAnswered ? (game.my_response_text ?? "") : textAnswer}
                    disabled={answerDisabled || (game.game_type === "spin_wheel_challenge" && game.wheel_spin_index == null)}
                    onChange={(e) => setTextAnswer(e.target.value)}
                  />
                  {!alreadyAnswered && (
                    <div className="form-actions" style={{ marginTop: 10 }}>
                      <button
                        type="button"
                        className="button button-dark"
                        disabled={answerDisabled || !textAnswer.trim() || (game.game_type === "spin_wheel_challenge" && game.wheel_spin_index == null)}
                        onClick={() =>
                          answerMutation.mutate({
                            sid: game.id,
                            qid: q.id,
                            text: textAnswer.trim(),
                          })
                        }
                      >
                        <Send size={14} aria-hidden="true" /> Submit Response
                      </button>
                    </div>
                  )}
                </div>
              ) : isNominationMechanic ? (
                <div className="game-options-grid">
                  {joinedPlayers.map((p) => {
                    const isSelected = game.my_target_user_id === p.user_id;
                    return (
                      <button
                        key={p.user_id}
                        type="button"
                        className={`game-option-btn ${isSelected ? "game-option-selected" : ""}`}
                        disabled={answerDisabled}
                        onClick={() =>
                          answerMutation.mutate({
                            sid: game.id,
                            qid: q.id,
                            targetUserId: p.user_id,
                          })
                        }
                      >
                        <span>{p.full_name}</span>
                        {isSelected && <Check size={15} aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="game-options-grid">
                  {q.options.map((opt, idx) => {
                    const isSelected = game.my_answer_option_index === idx;
                    const isCorrect =
                      game.round_phase === "reveal" &&
                      q.correct_option_index !== null &&
                      q.correct_option_index !== undefined &&
                      q.correct_option_index === idx;
                    const isWrongSelected =
                      game.round_phase === "reveal" &&
                      isSelected &&
                      q.correct_option_index !== null &&
                      q.correct_option_index !== undefined &&
                      q.correct_option_index !== idx;
                    return (
                      <button
                        key={idx}
                        type="button"
                        className={`game-option-btn ${isSelected ? "game-option-selected" : ""} ${
                          isCorrect ? "game-option-correct" : ""
                        } ${isWrongSelected ? "game-option-wrong" : ""}`}
                        disabled={answerDisabled}
                        onClick={() =>
                          answerMutation.mutate({
                            sid: game.id,
                            qid: q.id,
                            idx,
                          })
                        }
                      >
                        <span>{opt}</span>
                        {isCorrect && <Check size={15} aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {game.round_phase === "question" && (
                <div className="form-actions" style={{ marginTop: 14, justifyContent: "space-between", flexWrap: "wrap" }}>
                  <span className="muted-copy">
                    {game.answered_user_ids.length} of {joinedPlayers.length} players answered
                    {alreadyAnswered ? " · Answer locked!" : ""}
                    {game.is_paused ? " · Paused" : ""}
                  </span>
                  {isHost && (
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="button button-outline"
                        disabled={pauseMutation.isPending}
                        onClick={() => pauseMutation.mutate({ sid: game.id, paused: !game.is_paused })}
                      >
                        {game.is_paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
                        {game.is_paused ? "Resume" : "Pause"}
                      </button>
                      <button
                        type="button"
                        className="button button-dark"
                        disabled={revealMutation.isPending}
                        onClick={() => revealMutation.mutate(game.id)}
                      >
                        Reveal Answer
                      </button>
                    </div>
                  )}
                </div>
              )}

              {game.round_phase === "reveal" && (
                <div className="game-reveal-box">
                  <strong>Answer Reveal</strong>
                  {q.explanation && <p>{q.explanation}</p>}
                  {game.round_answers.length > 0 && (
                    <div className="member-cards" style={{ marginTop: 8 }}>
                      {game.round_answers.map((ans) => {
                        const targetPlayer = ans.target_user_id
                          ? game.players.find((pl) => pl.user_id === ans.target_user_id)?.full_name
                          : null;
                        const pickedLabel =
                          ans.response_text ||
                          (targetPlayer ? `Nominated: ${targetPlayer}` : null) ||
                          (ans.selected_option_index !== null && ans.selected_option_index !== undefined
                            ? `Picked: ${q.options[ans.selected_option_index]}`
                            : "Submitted");
                        return (
                          <div key={ans.user_id} className="member-card-row">
                            <div className="member-card-copy">
                              <strong>{ans.full_name}</strong>
                              <span>{pickedLabel}</span>
                            </div>
                            <span className={`role-badge role-${ans.points_awarded > 0 ? "admin" : "member"}`}>
                              {ans.points_awarded > 0 ? `+${ans.points_awarded} pts` : "0 pts"}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {isHost && (
                    <div className="form-actions" style={{ marginTop: 12 }}>
                      <button
                        type="button"
                        className="button button-dark"
                        disabled={nextMutation.isPending}
                        onClick={() => nextMutation.mutate(game.id)}
                      >
                        {game.current_round >= game.total_rounds ? "Finish & Show Results" : "Next Question"}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>

            <LeaderboardSection scores={game.leaderboard} />
          </motion.div>
          );
        })()}

        {game.status === "completed" && (
          <motion.div
            className="games-sections"
            initial={prefersReduced ? false : { opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.3 }}
          >
            <section className="panel form-panel game-winner-banner">
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Trophy size={26} aria-hidden="true" />
                <div>
                  <h3>
                    {game.winners.length > 0
                      ? `Winner${game.winners.length > 1 ? "s" : ""}: ${game.winners.map((w) => w.full_name).join(", ")}`
                      : "Game Completed!"}
                  </h3>
                  <p className="muted-copy">
                    {game.winners.length > 0
                      ? `Finished with ${game.winners[0].score} points across ${game.total_rounds} rounds.`
                      : "Thanks for playing together!"}
                  </p>
                </div>
              </div>
              {game.leaderboard.length > 0 && (
                <div className="winner-podium">
                  {game.leaderboard.slice(0, 3).map((entry) => (
                    <div key={entry.user_id} className={`winner-podium-card surface-3d ${entry.rank === 1 ? "winner-podium-first" : ""}`}>
                      <span className="role-badge role-owner">#{entry.rank}</span>
                      <strong>{entry.full_name}</strong>
                      <span>{entry.score} pts</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="form-actions" style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className="button button-dark"
                  disabled={rematchMutation.isPending}
                  onClick={() => rematchMutation.mutate(game.id)}
                >
                  {rematchMutation.isPending ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
                  Rematch
                </button>
                <button type="button" className="button button-outline" onClick={() => navigate("/games")}>
                  Play Another Game
                </button>
              </div>
            </section>
            <LeaderboardSection scores={game.leaderboard} />
          </motion.div>
        )}

        {game.status === "cancelled" && (
          <div className="status-banner status-error">This game session was cancelled.</div>
        )}
      </div>
    );
  }

  // Game Discovery & Creation View (/games)
  const members = membersQuery.data ?? [];
  const otherMembers = members.filter((m) => m.user_id !== user?.id);
  const sessions = sessionsQuery.data ?? [];

  return (
    <div className="games-page">
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> MULTIPLAYER EXPERIENCE STUDIO</div>
          <h1>Group Games &amp; Challenges</h1>
          <p className="welcome-subtitle">
            Generate varied AI-hosted games, trivia, voting challenges, and creative rounds for {selectedFamily.name}.
          </p>
        </div>
        <select
          aria-label="Select group"
          className="role-select"
          style={{ minHeight: 38, padding: "0 10px", fontSize: 12 }}
          value={selectedFamily.id}
          onChange={(e) => setActiveFamilyId(e.target.value)}
        >
          {families.map((fam) => (
            <option key={fam.id} value={fam.id}>{fam.name}</option>
          ))}
        </select>
      </div>

      {feedback && (
        <div className={`status-banner ${feedback.type === "error" ? "status-error" : "status-success"}`} role="alert">
          {feedback.text}
        </div>
      )}

      <section className="panel form-panel" aria-label="3D Interactive Game Rooms">
        <div className="panel-heading">
          <div>
            <h3>3D Interactive Game Rooms</h3>
            <span className="muted-copy" style={{ fontSize: 12 }}>
              Jump into instant 3D solo practice or host a live multiplayer room for {selectedFamily.name}.
            </span>
          </div>
        </div>
        <div className="rooms-3d-grid" style={{ marginTop: 12 }}>
          <div className="room-3d-card surface-3d">
            <div className="room-3d-head">
              <span className="rps-emoji-3d" aria-hidden="true">🪨📄✂️</span>
              <div>
                <strong>3D Rock-Paper-Scissors Arena</strong>
                <p className="muted-copy" style={{ margin: "2px 0 0", fontSize: 12 }}>
                  Tactile 3D gesture cards &amp; simultaneous showdown reveal.
                </p>
              </div>
            </div>
            <div className="form-actions" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="button button-dark"
                disabled={launchPresetRoomMutation.isPending}
                onClick={() => launchPresetRoomMutation.mutate("rps")}
              >
                Host Multiplayer Room
              </button>
              <button
                type="button"
                className="button button-outline"
                onClick={() => setActiveSoloRoom((curr) => (curr === "rps" ? null : "rps"))}
              >
                {activeSoloRoom === "rps" ? "Hide Solo Arena" : "Play Solo vs AI"}
              </button>
            </div>
          </div>

          <div className="room-3d-card surface-3d">
            <div className="room-3d-head">
              <span className="rps-emoji-3d" aria-hidden="true">🎡</span>
              <div>
                <strong>3D Mystery Spin Wheel Room</strong>
                <p className="muted-copy" style={{ margin: "2px 0 0", fontSize: 12 }}>
                  Animated 3D wheel with story twists, hot takes &amp; group dares.
                </p>
              </div>
            </div>
            <div className="form-actions" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="button button-dark"
                disabled={launchPresetRoomMutation.isPending}
                onClick={() => launchPresetRoomMutation.mutate("spin")}
              >
                Host Multiplayer Room
              </button>
              <button
                type="button"
                className="button button-outline"
                onClick={() => setActiveSoloRoom((curr) => (curr === "spin" ? null : "spin"))}
              >
                {activeSoloRoom === "spin" ? "Hide Spin Wheel" : "Spin Solo"}
              </button>
            </div>
          </div>
        </div>
      </section>

      {activeSoloRoom === "rps" && (
        <Suspense fallback={<div role="status" className="status-banner status-info">Loading arena...</div>}><RockPaperScissors3DRoom mode="solo" onClose={() => setActiveSoloRoom(null)} /></Suspense>
      )}
      {activeSoloRoom === "spin" && (
        <Suspense fallback={<div role="status" className="status-banner status-info">Loading wheel...</div>}><SpinWheel3DRoom mode="solo" onClose={() => setActiveSoloRoom(null)} /></Suspense>
      )}

      <section className="panel form-panel">
        <div className="panel-heading">
          <div><h3>Create a New Game</h3></div>
        </div>
        <div className="game-category-grid" role="group" aria-label="Explore game categories">
          {GAME_CATEGORIES.map((c, index) => {
            const Icon = CATEGORY_ICONS[index] ?? BookOpen;
            const active = category === c.value;
            return (
              <button
                key={c.value}
                type="button"
                aria-pressed={active}
                className={`game-category-card surface-3d ${active ? "game-category-active" : ""}`}
                onClick={() => setCategory(c.value)}
              >
                <Icon className="category-icon" size={20} aria-hidden="true" />
                <strong>{c.label}</strong>
                <span>{c.tagline}</span>
              </button>
            );
          })}
        </div>
        <div className="form-row-2" style={{ marginTop: 12 }}>
          <label className="field">
            <span>Category</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              {GAME_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Difficulty</span>
            <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as GameDifficulty)}>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="challenging">Challenging</option>
            </select>
          </label>
        </div>
        <div className="form-row-2" style={{ marginTop: 10 }}>
          <label className="field">
            <span>Rounds</span>
            <select value={rounds} onChange={(e) => setRounds(Number(e.target.value))}>
              <option value={3}>3 Rounds</option>
              <option value={5}>5 Rounds</option>
              <option value={7}>7 Rounds</option>
            </select>
          </label>
          <div className="field">
            <span>AI Host Personality</span>
            <span className="muted-copy">{HOST_PERSONALITIES.find((hp) => hp.value === hostPersonality)?.label}</span>
          </div>
        </div>
        <div className="host-personality-grid" role="group" aria-label="AI Host Personality">
          {HOST_PERSONALITIES.map((hp) => (
            <button
              key={hp.value}
              type="button"
              aria-pressed={hostPersonality === hp.value}
              className={`host-personality-card ${hostPersonality === hp.value ? "host-personality-active" : ""}`}
              onClick={() => setHostPersonality(hp.value)}
            >
              <strong>{hp.label}</strong>
              <span>{hp.tagline}</span>
            </button>
          ))}
        </div>
        <div className="form-row-2" style={{ marginTop: 10 }}>
          <label className="field" style={{ gridColumn: "1 / -1" }}>
            <span>Topic hint (optional)</span>
            <input
              type="text"
              placeholder="e.g. Travel memories, food favorites, mystery challenge..."
              value={topicHint}
              onChange={(e) => setTopicHint(e.target.value)}
            />
          </label>
        </div>
        <div className="form-actions" style={{ marginTop: 12 }}>
          <button
            type="button"
            className="button button-dark"
            disabled={generateMutation.isPending}
            onClick={() => generateMutation.mutate({ requireDifferent: false })}
          >
            {generateMutation.isPending ? <Loader2 size={15} className="spin" aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" />}
            {generateMutation.isPending ? "Generating..." : "Generate Game with AI"}
          </button>
        </div>
      </section>

      {preview && (
        <section className="panel form-panel proposal-card experience-card experience-card-game">
          <div className="proposal-card-head">
            <Gamepad2 size={16} aria-hidden="true" />
            <strong>Preview: {preview.title} ({preview.total_rounds} rounds · {preview.difficulty})</strong>
          </div>
          <p className="muted-copy">{preview.description}</p>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
            <span className="role-badge role-admin">{preview.game_type}</span>
            {preview.estimated_duration_minutes && (
              <span className="role-badge role-member">~{preview.estimated_duration_minutes} min</span>
            )}
            {preview.scoring_model && (
              <span className="role-badge role-member">{preview.scoring_model}</span>
            )}
          </div>
          {preview.objective && (
            <p style={{ fontSize: 13, marginTop: 8 }}><strong>Objective:</strong> {preview.objective}</p>
          )}
          {preview.rules.length > 0 && (
            <ul className="proposal-workflow">
              {preview.rules.map((r, i) => <li key={i}>{r}</li>)}
            </ul>
          )}
          <div className="field" style={{ marginTop: 10 }}>
            <span>Invite group members ({invitedIds.length} selected)</span>
            <div className="participant-checklist">
              {otherMembers.map((m) => (
                <label key={m.user_id} className="participant-check-item">
                  <input
                    type="checkbox"
                    checked={invitedIds.includes(m.user_id)}
                    onChange={() =>
                      setInvitedIds((prev) =>
                        prev.includes(m.user_id) ? prev.filter((id) => id !== m.user_id) : [...prev, m.user_id],
                      )
                    }
                  />
                  <span>{m.full_name}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="form-actions" style={{ marginTop: 12 }}>
            <button
              type="button"
              className="button button-dark"
              disabled={createSessionMutation.isPending}
              onClick={() => createSessionMutation.mutate()}
            >
              {createSessionMutation.isPending ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
              Create Game Lobby
            </button>
            <button
              type="button"
              className="button button-outline"
              disabled={generateMutation.isPending}
              onClick={() => generateMutation.mutate({ requireDifferent: true })}
            >
              <RefreshCw size={14} aria-hidden="true" /> Generate Another
            </button>
            <button type="button" className="button button-outline" onClick={() => setPreview(null)}>
              Discard Preview
            </button>
          </div>
        </section>
      )}

      <section className="panel form-panel">
        <div className="panel-heading">
          <div><h3>Group Game Sessions ({sessions.length})</h3></div>
        </div>
        {sessionsQuery.isPending ? (
          <div className="status-banner status-info" style={{ marginTop: 10 }}>
            <Loader2 size={14} className="spin" aria-hidden="true" /> Loading sessions...
          </div>
        ) : sessions.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 10 }}>
            No multiplayer games yet. Generate one above to start playing!
          </p>
        ) : (
          <div className="activities-grid" style={{ marginTop: 12 }}>
            {sessions.map((s) => (
              <div key={s.id} className="activity-card-btn game-session-card" style={{ cursor: "default" }}>
                <div className="activity-card-top">
                  <span className={`role-badge role-${s.status === "active" ? "admin" : "owner"}`}>{s.status}</span>
                  <small>{s.difficulty} · {s.total_rounds} rounds</small>
                </div>
                <strong>{s.title}</strong>
                <span className="activity-card-summary">{s.description}</span>
                <div className="activity-card-footer">
                  <span className="activity-rsvp-foot">{s.joined_count} joined</span>
                  <button
                    type="button"
                    className="button button-dark"
                    style={{ padding: "4px 12px", minHeight: 28, fontSize: 11.5 }}
                    onClick={() => navigate(`/games/${s.id}`)}
                  >
                    {s.status === "lobby" ? "Enter Lobby" : "Open Game"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function LeaderboardSection({ scores }: { scores: { user_id: string; full_name: string; score: number; correct_count: number; rank: number }[] }) {
  return (
    <section className="panel form-panel">
      <div className="panel-heading">
        <div><h3>Live Leaderboard</h3></div>
      </div>
      {scores.length === 0 ? (
        <p className="muted-copy" style={{ marginTop: 8 }}>No scores yet.</p>
      ) : (
        <div className="member-cards" style={{ marginTop: 10 }}>
          {scores.map((s) => (
            <div key={s.user_id} className="member-card-row leaderboard-row">
              <span className="player-avatar" aria-hidden="true">{playerInitials(s.full_name)}</span>
              <div className="member-card-copy" style={{ flex: 1 }}>
                <strong>
                  #{s.rank} {s.full_name} {s.rank === 1 && s.score > 0 ? <Crown size={13} aria-hidden="true" /> : null}
                </strong>
                <span>{s.correct_count} correct</span>
                <div className="leaderboard-bar" aria-hidden="true">
                  <span style={{ width: `${Math.max(0, (s.score / Math.max(1, ...scores.map(entry => entry.score))) * 100)}%` }} />
                </div>
              </div>
              <span className="role-badge role-admin">{s.score} pts</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
