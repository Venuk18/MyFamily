import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { GamesPage } from "./GamesPage";

const listFamiliesMock = vi.fn();
const listMembersMock = vi.fn();
const listGameSessionsMock = vi.fn();
const generateGamePreviewMock = vi.fn();
const createGameSessionMock = vi.fn();
const getGameSessionMock = vi.fn();
const submitGameAnswerMock = vi.fn();

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1", email: "arjun@example.com" }, loading: false }),
}));

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    listFamilies: (...args: unknown[]) => listFamiliesMock(...args),
    listFamilyMembers: (...args: unknown[]) => listMembersMock(...args),
    listGameSessions: (...args: unknown[]) => listGameSessionsMock(...args),
    generateGamePreview: (...args: unknown[]) => generateGamePreviewMock(...args),
    createGameSession: (...args: unknown[]) => createGameSessionMock(...args),
    getGameSession: (...args: unknown[]) => getGameSessionMock(...args),
    submitGameAnswer: (...args: unknown[]) => submitGameAnswerMock(...args),
  };
});

function renderGames(initialPath = "/games") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/games" element={<GamesPage />} />
          <Route path="/games/:sessionId" element={<GamesPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("GamesPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    listFamiliesMock.mockResolvedValue([
      { id: "fam-1", name: "The Sharmas", kind: "family", created_by: "u1", role: "owner", member_count: 2 },
    ]);
    listMembersMock.mockResolvedValue([
      { user_id: "u1", full_name: "Arjun Sharma", role: "owner" },
      { user_id: "u2", full_name: "Priya Sharma", role: "member" },
    ]);
    listGameSessionsMock.mockResolvedValue([]);
  });

  it("generates a game preview without creating a session until confirmed", async () => {
    generateGamePreviewMock.mockResolvedValueOnce({
      family_id: "fam-1",
      family_name: "The Sharmas",
      title: "Who Knows the Sharmas Best?",
      description: "Playful family trivia",
      game_type: "who_knows_best",
      category: "bonding_game",
      difficulty: "easy",
      instructions: ["Join lobby"],
      rules: ["One guess per round"],
      total_rounds: 2,
      questions: [
        { round_number: 1, prompt: "Q1?", options: ["A", "B"], correct_option_index: 0, explanation: "Because A", points: 100 },
      ],
      model_used: "sarvam-105b-conversations",
    });

    createGameSessionMock.mockResolvedValueOnce({
      id: "game-1",
      family_id: "fam-1",
      family_name: "The Sharmas",
      title: "Who Knows the Sharmas Best?",
      description: "Playful family trivia",
      game_type: "who_knows_best",
      category: "bonding_game",
      difficulty: "easy",
      instructions: ["Join lobby"],
      rules: ["One guess per round"],
      total_rounds: 1,
      min_players: 2,
      current_round: 0,
      round_phase: "lobby",
      status: "lobby",
      created_by: "u1",
      players: [
        { user_id: "u1", full_name: "Arjun Sharma", status: "joined", is_ready: true },
        { user_id: "u2", full_name: "Priya Sharma", status: "pending", is_ready: false },
      ],
      answered_user_ids: [],
      round_answers: [],
      leaderboard: [],
      winners: [],
    });

    getGameSessionMock.mockResolvedValueOnce({
      id: "game-1",
      family_id: "fam-1",
      family_name: "The Sharmas",
      title: "Who Knows the Sharmas Best?",
      description: "Playful family trivia",
      game_type: "who_knows_best",
      category: "bonding_game",
      difficulty: "easy",
      instructions: ["Join lobby"],
      rules: ["One guess per round"],
      total_rounds: 1,
      min_players: 2,
      current_round: 0,
      round_phase: "lobby",
      status: "lobby",
      created_by: "u1",
      players: [
        { user_id: "u1", full_name: "Arjun Sharma", status: "joined", is_ready: true },
        { user_id: "u2", full_name: "Priya Sharma", status: "pending", is_ready: false },
      ],
      answered_user_ids: [],
      round_answers: [],
      leaderboard: [],
      winners: [],
    });

    renderGames("/games");
    expect(await screen.findByRole("heading", { name: /Group Games & Challenges/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Generate Game with AI/i }));
    expect(await screen.findByText(/Preview: Who Knows the Sharmas Best\?/i)).toBeInTheDocument();
    expect(createGameSessionMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Create Game Lobby/i }));
    await waitFor(() => {
      expect(createGameSessionMock).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText(/Game Lobby/i)).toBeInTheDocument();
  });

  it("renders active question, answer submission, and completed winner recap", async () => {
    getGameSessionMock.mockResolvedValueOnce({
      id: "game-2",
      family_id: "fam-1",
      family_name: "The Sharmas",
      title: "Family Trivia",
      description: "Fun round",
      game_type: "who_knows_best",
      category: "bonding_game",
      difficulty: "easy",
      instructions: [],
      rules: [],
      total_rounds: 2,
      min_players: 2,
      current_round: 1,
      round_phase: "question",
      status: "active",
      created_by: "u1",
      players: [
        { user_id: "u1", full_name: "Arjun Sharma", status: "joined", is_ready: true },
        { user_id: "u2", full_name: "Priya Sharma", status: "joined", is_ready: true },
      ],
      current_question: {
        id: "q-1",
        round_number: 1,
        prompt: "Who loves coffee most?",
        options: ["Rajesh", "Arjun"],
        points: 100,
        correct_option_index: null,
        explanation: null,
      },
      my_answer_option_index: null,
      answered_user_ids: [],
      round_answers: [],
      leaderboard: [{ user_id: "u1", full_name: "Arjun Sharma", score: 0, correct_count: 0, answered_count: 0, rank: 1 }],
      winners: [],
    });

    submitGameAnswerMock.mockResolvedValueOnce({
      id: "game-2",
      family_id: "fam-1",
      family_name: "The Sharmas",
      title: "Family Trivia",
      description: "Fun round",
      game_type: "who_knows_best",
      category: "bonding_game",
      difficulty: "easy",
      instructions: [],
      rules: [],
      total_rounds: 2,
      min_players: 2,
      current_round: 1,
      round_phase: "reveal",
      status: "active",
      created_by: "u1",
      players: [
        { user_id: "u1", full_name: "Arjun Sharma", status: "joined", is_ready: true },
        { user_id: "u2", full_name: "Priya Sharma", status: "joined", is_ready: true },
      ],
      current_question: {
        id: "q-1",
        round_number: 1,
        prompt: "Who loves coffee most?",
        options: ["Rajesh", "Arjun"],
        points: 100,
        correct_option_index: 0,
        explanation: "Rajesh always brews coffee.",
      },
      my_answer_option_index: 0,
      answered_user_ids: ["u1"],
      round_answers: [
        { user_id: "u1", full_name: "Arjun Sharma", selected_option_index: 0, is_correct: true, points_awarded: 100 },
      ],
      leaderboard: [{ user_id: "u1", full_name: "Arjun Sharma", score: 100, correct_count: 1, answered_count: 1, rank: 1 }],
      winners: [],
    });

    renderGames("/games/game-2");
    expect(await screen.findByText("Who loves coffee most?")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Rajesh" }));
    await waitFor(() => {
      expect(submitGameAnswerMock).toHaveBeenCalledWith("game-2", "q-1", {
        selected_option_index: 0,
        response_text: null,
        target_user_id: null,
      });
    });
    expect(await screen.findByText("Rajesh always brews coffee.")).toBeInTheDocument();
    expect(screen.getAllByText("100 pts").length).toBeGreaterThanOrEqual(2);
  });

  it("supports creative text response submission and Generate Another", async () => {
    getGameSessionMock.mockResolvedValueOnce({
      id: "game-3",
      family_id: "fam-1",
      family_name: "The Sharmas",
      title: "Family Pitch-Off",
      description: "Pitch funny slogans",
      game_type: "creative_challenge",
      category: "creative_game",
      difficulty: "easy",
      instructions: [],
      rules: [],
      total_rounds: 1,
      min_players: 2,
      current_round: 1,
      round_phase: "question",
      status: "active",
      created_by: "u1",
      host_announcement: "Let the creative pitches begin!",
      players: [
        { user_id: "u1", full_name: "Arjun Sharma", status: "joined", is_ready: true },
        { user_id: "u2", full_name: "Priya Sharma", status: "joined", is_ready: true },
      ],
      current_question: {
        id: "q-c1",
        round_number: 1,
        prompt: "Pitch a family motto!",
        response_type: "creative_response",
        options: [],
        points: 120,
      },
      answered_user_ids: [],
      round_answers: [],
      leaderboard: [],
      winners: [],
    });

    submitGameAnswerMock.mockResolvedValueOnce({
      id: "game-3",
      family_id: "fam-1",
      family_name: "The Sharmas",
      title: "Family Pitch-Off",
      description: "Pitch funny slogans",
      game_type: "creative_challenge",
      category: "creative_game",
      difficulty: "easy",
      instructions: [],
      rules: [],
      total_rounds: 1,
      min_players: 2,
      current_round: 1,
      round_phase: "question",
      status: "active",
      created_by: "u1",
      players: [
        { user_id: "u1", full_name: "Arjun Sharma", status: "joined", is_ready: true },
        { user_id: "u2", full_name: "Priya Sharma", status: "joined", is_ready: true },
      ],
      current_question: {
        id: "q-c1",
        round_number: 1,
        prompt: "Pitch a family motto!",
        response_type: "creative_response",
        options: [],
        points: 120,
      },
      my_response_text: "Chai & Cheers!",
      answered_user_ids: ["u1"],
      round_answers: [],
      leaderboard: [],
      winners: [],
    });

    renderGames("/games/game-3");
    expect(await screen.findByText(/Let the creative pitches begin!/i)).toBeInTheDocument();
    const input = await screen.findByPlaceholderText(/Write your creative response/i);
    fireEvent.change(input, { target: { value: "Chai & Cheers!" } });
    fireEvent.click(screen.getByRole("button", { name: /Submit Response/i }));
    await waitFor(() => {
      expect(submitGameAnswerMock).toHaveBeenCalledWith("game-3", "q-c1", {
        selected_option_index: null,
        response_text: "Chai & Cheers!",
        target_user_id: null,
      });
    });
  });

  it("opens 3D Rock-Paper-Scissors solo arena and 3D Mystery Spin Wheel room", async () => {
    renderGames("/games");
    expect(await screen.findByText(/3D Rock-Paper-Scissors Arena/i)).toBeInTheDocument();
    expect(screen.getByText(/3D Mystery Spin Wheel Room/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Play Solo vs AI/i }));
    expect(await screen.findByText(/Quick Solo Match vs MyFamily AI Companion/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Rock \(Crushes Scissors\)/i }));
    expect(await screen.findByText(/Clash in 3/i)).toBeInTheDocument();
    expect(await screen.findByText(/^VS$/, {}, { timeout: 6000 })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Spin Solo/i }));
    expect(await screen.findByRole("button", { name: /Spin the 3D Wheel/i })).toBeInTheDocument();
  });
});
