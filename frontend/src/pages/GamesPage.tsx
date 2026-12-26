import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  Crown,
  Gamepad2,
  Loader2,
  Play,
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
  listFamilies,
  listFamilyMembers,
  listGameSessions,
  respondToGame,
  revealGameAnswer,
  setGamePlayerReady,
  startGameSession,
  submitGameAnswer,
} from "../lib/api";
import type { GameDifficulty, GeneratedGamePreview } from "../lib/api";
import { supabase } from "../lib/supabase";
import { useUiStore } from "../uiStore";

const GAME_CATEGORIES = [
  { value: "bonding_game", label: "Bonding Game" },
  { value: "quick_game", label: "Quick Game" },
  { value: "memory_activities", label: "Memory Trivia" },
  { value: "group_challenges", label: "Group Challenge" },
];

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
  const [topicHint, setTopicHint] = useState("");
  const [preview, setPreview] = useState<GeneratedGamePreview | null>(null);
  const [invitedIds, setInvitedIds] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [createKey, setCreateKey] = useState(() => `game-${Date.now()}`);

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
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [sessionId, queryClient]);

  const generateMutation = useMutation({
    mutationFn: () =>
      generateGamePreview({
        family_id: familyId!,
        category,
        difficulty,
        rounds,
        topic_hint: topicHint.trim() || null,
      }),
    onSuccess: (data) => {
      setFeedback(null);
      setPreview(data);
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
        difficulty: preview!.difficulty,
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

  const readyMutation = useMutation({
    mutationFn: ({ sid, isReady }: { sid: string; isReady: boolean }) => setGamePlayerReady(sid, isReady),
    onSuccess: (updated) => queryClient.setQueryData(["game-session", updated.id], updated),
  });

  const startMutation = useMutation({
    mutationFn: (sid: string) => startGameSession(sid),
    onSuccess: (updated) => queryClient.setQueryData(["game-session", updated.id], updated),
    onError: (err) => setFeedback({ type: "error", text: err instanceof Error ? err.message : "Cannot start game." }),
  });

  const answerMutation = useMutation({
    mutationFn: ({ sid, qid, idx }: { sid: string; qid: string; idx: number }) => submitGameAnswer(sid, qid, idx),
    onSuccess: (updated) => queryClient.setQueryData(["game-session", updated.id], updated),
    onError: (err) => setFeedback({ type: "error", text: err instanceof Error ? err.message : "Could not submit answer." }),
  });

  const revealMutation = useMutation({
    mutationFn: (sid: string) => revealGameAnswer(sid),
    onSuccess: (updated) => queryClient.setQueryData(["game-session", updated.id], updated),
  });

  const nextMutation = useMutation({
    mutationFn: (sid: string) => advanceGameRound(sid),
    onSuccess: (updated) => queryClient.setQueryData(["game-session", updated.id], updated),
  });

  const cancelMutation = useMutation({
    mutationFn: (sid: string) => cancelGameSession(sid),
    onSuccess: (updated) => queryClient.setQueryData(["game-session", updated.id], updated),
  });

  if (familiesQuery.isPending) {
    return (
      <div className="status-banner status-info">
        <Loader2 size={16} className="spin" aria-hidden="true" /> Loading groups...
      </div>
    );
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
      <div className="activities-page">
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
              {game.family_name} · {game.difficulty} · {game.total_rounds} rounds
            </p>
          </div>
          <span className={`role-badge role-${game.status === "active" ? "admin" : "owner"}`}>
            {game.status} · {game.round_phase}
          </span>
        </div>

        {feedback && (
          <div className={`status-banner ${feedback.type === "error" ? "status-error" : "status-success"}`} role="alert">
            {feedback.text}
          </div>
        )}

        {game.status === "lobby" && (
          <div className="activities-sections">
            <section className="panel form-panel">
              <div className="panel-heading">
                <div><h3>Game Lobby</h3></div>
              </div>
              <p className="muted-copy" style={{ marginTop: 6 }}>{game.description}</p>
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
              <div className="member-cards" style={{ marginTop: 10 }}>
                {game.players.map((p) => (
                  <div key={p.user_id} className="member-card-row">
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

        {game.status === "active" && game.current_question && (
          <div className="activities-sections">
            <section className="panel form-panel">
              <div className="panel-heading">
                <div>
                  <h3>Round {game.current_question.round_number} of {game.total_rounds}</h3>
                </div>
                <span className="role-badge role-owner">{game.current_question.points} pts</span>
              </div>
              <p style={{ fontSize: 16, fontWeight: 600, marginTop: 10 }}>{game.current_question.prompt}</p>

              <div className="game-options-grid">
                {game.current_question.options.map((opt, idx) => {
                  const isSelected = game.my_answer_option_index === idx;
                  const isCorrect =
                    game.round_phase === "reveal" && game.current_question?.correct_option_index === idx;
                  const isWrongSelected =
                    game.round_phase === "reveal" && isSelected && game.current_question?.correct_option_index !== idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      className={`game-option-btn ${isSelected ? "game-option-selected" : ""} ${
                        isCorrect ? "game-option-correct" : ""
                      } ${isWrongSelected ? "game-option-wrong" : ""}`}
                      disabled={
                        game.round_phase !== "question" ||
                        game.my_answer_option_index !== null && game.my_answer_option_index !== undefined ||
                        myPlayer?.status !== "joined" ||
                        answerMutation.isPending
                      }
                      onClick={() =>
                        answerMutation.mutate({
                          sid: game.id,
                          qid: game.current_question!.id,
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

              {game.round_phase === "question" && (
                <div className="form-actions" style={{ marginTop: 14, justifyContent: "space-between" }}>
                  <span className="muted-copy">
                    {game.answered_user_ids.length} of {joinedPlayers.length} players answered
                    {game.my_answer_option_index !== null && game.my_answer_option_index !== undefined
                      ? " · Answer locked!"
                      : ""}
                  </span>
                  {isHost && (
                    <button
                      type="button"
                      className="button button-dark"
                      disabled={revealMutation.isPending}
                      onClick={() => revealMutation.mutate(game.id)}
                    >
                      Reveal Answer
                    </button>
                  )}
                </div>
              )}

              {game.round_phase === "reveal" && (
                <div className="game-reveal-box">
                  <strong>Answer Reveal</strong>
                  {game.current_question.explanation && <p>{game.current_question.explanation}</p>}
                  {game.round_answers.length > 0 && (
                    <div className="member-cards" style={{ marginTop: 8 }}>
                      {game.round_answers.map((ans) => (
                        <div key={ans.user_id} className="member-card-row">
                          <div className="member-card-copy">
                            <strong>{ans.full_name}</strong>
                            <span>Picked: {game.current_question?.options[ans.selected_option_index]}</span>
                          </div>
                          <span className={`role-badge role-${ans.is_correct ? "admin" : "member"}`}>
                            {ans.is_correct ? `+${ans.points_awarded} pts` : "0 pts"}
                          </span>
                        </div>
                      ))}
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
          </div>
        )}

        {game.status === "completed" && (
          <div className="activities-sections">
            <section className="panel form-panel game-winner-banner">
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Trophy size={24} aria-hidden="true" />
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
              <div className="form-actions" style={{ marginTop: 12 }}>
                <button type="button" className="button button-dark" onClick={() => navigate("/games")}>
                  Play Another Game
                </button>
              </div>
            </section>
            <LeaderboardSection scores={game.leaderboard} />
          </div>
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
    <div className="activities-page">
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> MULTIPLAYER BONDING GAME</div>
          <h1>Who Knows the Group Best?</h1>
          <p className="welcome-subtitle">
            Generate an AI-personalized trivia game for {selectedFamily.name} and play live together.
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

      <section className="panel form-panel">
        <div className="panel-heading">
          <div><h3>Create a New Game</h3></div>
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
          <label className="field">
            <span>Topic hint (optional)</span>
            <input
              type="text"
              placeholder="e.g. Travel memories, food favorites..."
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
            onClick={() => generateMutation.mutate()}
          >
            {generateMutation.isPending ? <Loader2 size={15} className="spin" aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" />}
            {generateMutation.isPending ? "Generating..." : "Generate Game with AI"}
          </button>
        </div>
      </section>

      {preview && (
        <section className="panel form-panel proposal-card">
          <div className="proposal-card-head">
            <Gamepad2 size={16} aria-hidden="true" />
            <strong>Preview: {preview.title} ({preview.total_rounds} rounds · {preview.difficulty})</strong>
          </div>
          <p className="muted-copy">{preview.description}</p>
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
              <div key={s.id} className="activity-card-btn" style={{ cursor: "default" }}>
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
            <div key={s.user_id} className="member-card-row">
              <div className="member-card-copy">
                <strong>
                  #{s.rank} {s.full_name} {s.rank === 1 && s.score > 0 ? <Crown size={13} aria-hidden="true" /> : null}
                </strong>
                <span>{s.correct_count} correct</span>
              </div>
              <span className="role-badge role-admin">{s.score} pts</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
