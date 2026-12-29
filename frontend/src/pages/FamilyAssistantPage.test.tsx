import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { useUiStore } from "../uiStore";
import { FamilyAssistantPage } from "./FamilyAssistantPage";

const listFamiliesMock = vi.fn();
const listMembersMock = vi.fn();
const askFamilyAssistantMock = vi.fn();
const createFamilyActivityMock = vi.fn();
const createFamilyTaskMock = vi.fn();
const executeProposalMock = vi.fn();
const getProactiveMock = vi.fn();
const sendProactiveFeedbackMock = vi.fn();
const getPreferencesMock = vi.fn();
const updatePreferencesMock = vi.fn();
const listStoriesMock = vi.fn();
const contributeStoryMock = vi.fn();
const startNewSessionMock = vi.fn();
const historyMock = vi.fn();

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1", email: "arjun@example.com" }, loading: false }),
}));

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    listFamilies: (...args: unknown[]) => listFamiliesMock(...args),
    listFamilyMembers: (...args: unknown[]) => listMembersMock(...args),
    askFamilyAssistant: (...args: unknown[]) => askFamilyAssistantMock(...args),
    createFamilyActivity: (...args: unknown[]) => createFamilyActivityMock(...args),
    createFamilyTask: (...args: unknown[]) => createFamilyTaskMock(...args),
    executeAssistantProposal: (...args: unknown[]) => executeProposalMock(...args),
    getProactiveSuggestion: (...args: unknown[]) => getProactiveMock(...args),
    sendProactiveFeedback: (...args: unknown[]) => sendProactiveFeedbackMock(...args),
    getExperiencePreferences: (...args: unknown[]) => getPreferencesMock(...args),
    updateExperiencePreferences: (...args: unknown[]) => updatePreferencesMock(...args),
    listFamilyStories: (...args: unknown[]) => listStoriesMock(...args),
    contributeToStory: (...args: unknown[]) => contributeStoryMock(...args),
    startNewAssistantSession: (...args: unknown[]) => startNewSessionMock(...args),
    getProactiveConversationMessages: (...args: unknown[]) => historyMock(...args),
  };
});

function renderAssistant() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <FamilyAssistantPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("FamilyAssistantPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useUiStore.getState().setActiveFamilyId(null);
    listFamiliesMock.mockReset();
    listMembersMock.mockReset();
    askFamilyAssistantMock.mockReset();
    executeProposalMock.mockReset();
    getProactiveMock.mockReset();
    sendProactiveFeedbackMock.mockReset();
    getPreferencesMock.mockReset();
    updatePreferencesMock.mockReset();
    listStoriesMock.mockReset();
    contributeStoryMock.mockReset();
    startNewSessionMock.mockReset().mockResolvedValue({ status: "new_session_ready", conversation_id: "c1" });
    historyMock.mockReset().mockResolvedValue([]);
    listMembersMock.mockResolvedValue([
      { user_id: "u1", full_name: "Arjun Sharma", role: "owner" },
      { user_id: "u2", full_name: "Priya Sharma", role: "member" },
    ]);
    getProactiveMock.mockResolvedValue({ family_id: "fam-1", suggestion: null, suppressed_reason: "proactive_disabled" });
    listStoriesMock.mockResolvedValue([]);
    listFamiliesMock.mockResolvedValue([
      { id: "fam-1", name: "The Sharmas", kind: "family", created_by: "u1", role: "owner", member_count: 6 },
      { id: "fam-2", name: "College Friends", kind: "friends", created_by: "u2", role: "member", member_count: 6 },
    ]);
  });

  it("starts a fresh visible chat and opens voice mode without sending a prompt", async () => {
    askFamilyAssistantMock.mockResolvedValueOnce({
      family_id: "fam-1", family_name: "The Sharmas", question: "Hello",
      reply: "Hello back", found_in_family_data: true, source_message_ids: [], sources: [],
    });
    renderAssistant();
    const input = await screen.findByLabelText(/Ask a question about your family/i);
    fireEvent.change(input, { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText("Hello back")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /New Chat/i }));
    await waitFor(() => expect(screen.queryByText("Hello back")).not.toBeInTheDocument());
    expect(startNewSessionMock).toHaveBeenCalledWith("fam-1");
    fireEvent.click(screen.getAllByRole("button", { name: "Open voice assistant" })[0]);
    expect(screen.getByRole("region", { name: "Voice assistant stage" })).toBeInTheDocument();
    expect(askFamilyAssistantMock).toHaveBeenCalledTimes(1);
  });

  it("renders title, populates suggested question, shows loading, answer, and source references", async () => {
    let resolveAsk!: (val: unknown) => void;
    askFamilyAssistantMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveAsk = resolve;
        }),
    );

    renderAssistant();

    expect(await screen.findByRole("heading", { name: /Family AI Assistant/i })).toBeInTheDocument();

    const chip = screen.getByRole("button", { name: "What are our latest family plans?" });
    fireEvent.click(chip);

    const input = screen.getByLabelText(/Ask a question about your family/i) as HTMLInputElement;
    expect(input.value).toBe("What are our latest family plans?");

    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));
    expect(await screen.findByText(/Thinking for/i)).toBeInTheDocument();

    resolveAsk({
      family_id: "fam-1",
      family_name: "The Sharmas",
      question: "What are our latest family plans?",
      reply: "Sunday lunch is at 1:00 PM at home.",
      found_in_family_data: true,
      source_message_ids: ["m1"],
      sources: [
        {
          message_id: "m1",
          conversation_id: "conv-1",
          conversation_title: "Main Family",
          sender_name: "Rajesh Sharma",
          timestamp: "2026-12-25T10:00:00Z",
          snippet: "Sunday lunch is at 1:00 PM",
        },
      ],
      model_used: "sarvam-105b-conversations",
    });

    expect(await screen.findByText("Sunday lunch is at 1:00 PM at home.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Rajesh Sharma \(Main Family\)/i })).toBeInTheDocument();
  });

  it("shows error with retry and switches family context", async () => {
    askFamilyAssistantMock
      .mockRejectedValueOnce(new Error("Sarvam AI timed out"))
      .mockResolvedValueOnce({
        family_id: "",
        family_name: "MyFamily Companion",
        question: "Create a family quiz",
        reply: "Who would you like to play with?",
        found_in_family_data: false,
        source_message_ids: [],
        sources: [],
        clarification_required: true,
        clarification_question: "Who would you like to play with?",
        audience_selection_required: true,
        audience_options: [
          { id: "fam-1", name: "The Sharmas", kind: "family", member_count: 6 },
          { id: "fam-2", name: "College Friends", kind: "friends", member_count: 6 },
        ],
        model_used: "intent-classifier",
      })
      .mockResolvedValueOnce({
        family_id: "fam-2",
        family_name: "College Friends",
        question: "Create a family quiz",
        reply: "Coorg trip next month.",
        found_in_family_data: true,
        source_message_ids: [],
        sources: [],
        model_used: "sarvam-105b-conversations",
      });

    renderAssistant();
    await screen.findByRole("heading", { name: /Family AI Assistant/i });

    const input = screen.getByLabelText(/Ask a question about your family/i);
    fireEvent.change(input, { target: { value: "What did we discuss yesterday?" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));

    expect(await screen.findByText(/Sarvam AI timed out/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retry/i })).toBeInTheDocument();

    // Verify there is NO confusing family dropdown; AI asks who to play with inline instead
    expect(screen.queryByLabelText(/Select family/i)).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "Create a family quiz" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));

    expect(await screen.findByRole("region", { name: /Choose participants/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /College Friends/i }));

    await waitFor(() => {
      expect(askFamilyAssistantMock).toHaveBeenLastCalledWith("fam-2", "Create a family quiz", {
        outputLanguage: "en-IN",
      });
    });
    expect(await screen.findByText("Coorg trip next month.")).toBeInTheDocument();
  });

  it("renders AI activity proposal and creates activity only after explicit confirmation", async () => {
    askFamilyAssistantMock.mockResolvedValueOnce({
      family_id: "fam-1",
      family_name: "The Sharmas",
      question: "Plan dinner on 2028-01-10",
      reply: "I prepared a proposal for Family Dinner.",
      found_in_family_data: true,
      source_message_ids: [],
      sources: [],
      activity_proposal: {
        title: "Family Dinner",
        description: "Sunday dinner",
        category: "dinner",
        activity_date: "2028-01-10",
        start_time: "19:00",
        location: "Home",
        suggested_participant_ids: ["u2"],
        missing_fields: [],
        ready_to_confirm: true,
      },
      model_used: "sarvam-105b-conversations",
    });

    createFamilyActivityMock.mockResolvedValueOnce({
      id: "act-new",
      family_id: "fam-1",
      title: "Family Dinner",
      description: "Sunday dinner",
      category: "dinner",
      activity_date: "2028-01-10",
      status: "proposed",
      created_by: "u1",
      participants: [],
    });

    renderAssistant();
    await screen.findByRole("heading", { name: /Family AI Assistant/i });

    const input = screen.getByLabelText(/Ask a question about your family/i);
    fireEvent.change(input, { target: { value: "Plan dinner on 2028-01-10" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));

    expect(await screen.findByText(/Proposed Activity: Family Dinner/i)).toBeInTheDocument();
    expect(createFamilyActivityMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Confirm & Create Activity/i }));
    await waitFor(() => {
      expect(createFamilyActivityMock).toHaveBeenCalledWith(
        expect.objectContaining({
          family_id: "fam-1",
          title: "Family Dinner",
          activity_date: "2028-01-10",
        }),
      );
    });
    expect(await screen.findByText(/Created "Family Dinner"/i)).toBeInTheDocument();
  });

  it("renders AI task proposal and creates task only after explicit confirmation", async () => {
    askFamilyAssistantMock.mockResolvedValueOnce({
      family_id: "fam-1",
      family_name: "The Sharmas",
      question: "Assign Priya to buy groceries",
      reply: "I can create this task for Priya.",
      found_in_family_data: true,
      source_message_ids: [],
      sources: [],
      task_proposal: {
        action: "create",
        title: "Buy groceries",
        description: "Milk and veggies",
        assigned_to_id: "u2",
        assigned_to_name: "Priya Sharma",
        due_date: "2028-01-12",
        priority: "medium",
        missing_fields: [],
        ready_to_confirm: true,
      },
      model_used: "sarvam-105b-conversations",
    });

    createFamilyTaskMock.mockResolvedValueOnce({
      id: "task-new",
      family_id: "fam-1",
      title: "Buy groceries",
      description: "Milk and veggies",
      created_by: "u1",
      created_by_name: "Arjun Sharma",
      assigned_to: "u2",
      assigned_to_name: "Priya Sharma",
      priority: "medium",
      status: "pending",
      is_overdue: false,
    });

    renderAssistant();
    await screen.findByRole("heading", { name: /Family AI Assistant/i });

    const input = screen.getByLabelText(/Ask a question about your family/i);
    fireEvent.change(input, { target: { value: "Assign Priya to buy groceries" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));

    expect(await screen.findByText(/Proposed Task \(Create\): Buy groceries/i)).toBeInTheDocument();
    expect(createFamilyTaskMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Confirm & Create Task/i }));
    await waitFor(() => {
      expect(createFamilyTaskMock).toHaveBeenCalledWith(
        expect.objectContaining({
          family_id: "fam-1",
          title: "Buy groceries",
          assigned_to: "u2",
        }),
      );
    });
    expect(await screen.findByText(/Saved "Buy groceries"/i)).toBeInTheDocument();
  });

  it("renders proactive task recommendations, findings, follow-ups with history, and strips svg artifacts", async () => {
    askFamilyAssistantMock
      .mockResolvedValueOnce({
        family_id: "fam-1",
        family_name: "The Sharmas",
        question: "Propose a best task.",
        reply: "I found something worth following up on. <svg><path d='M0 0'/></svg> Let's finalize the Coorg homestay booking.",
        found_in_family_data: true,
        source_message_ids: ["m1"],
        sources: [
          {
            message_id: "m1",
            conversation_id: "conv-1",
            conversation_title: "Main Family",
            sender_name: "Neha",
            timestamp: "2026-12-25T10:05:00Z",
            snippet: "Let's book the homestay by Wednesday before prices go up.",
          },
        ],
        findings: [
          { kind: "suggestion", text: "Book homestay by Wednesday", source_message_ids: ["m1"] },
          { kind: "commitment", text: "Sneha offered to share options tonight", source_message_ids: ["m1"] },
        ],
        recommended_tasks: [
          {
            action: "create",
            title: "Finalize Coorg homestay booking",
            description: "Review options and book before Wednesday.",
            assigned_to_id: null,
            assigned_to_name: null,
            due_date: null,
            priority: "high",
            reason: "Neha noted prices may go up after Wednesday.",
            workflow_steps: ["Sneha shares options tonight", "Family reviews options"],
            missing_fields: [],
            ready_to_confirm: true,
          },
        ],
        suggested_followups: ["Why this task?"],
        model_used: "sarvam-105b-conversations",
      })
      .mockResolvedValueOnce({
        family_id: "fam-1",
        family_name: "The Sharmas",
        question: "Why this task?",
        reply: "Because prices may increase after Wednesday.",
        found_in_family_data: true,
        source_message_ids: ["m1"],
        sources: [],
        model_used: "sarvam-105b-conversations",
      });

    renderAssistant();
    await screen.findByRole("heading", { name: /Family AI Assistant/i });

    fireEvent.click(screen.getByRole("button", { name: "Propose a best task." }));
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));

    expect(
      await screen.findByText(/I found something worth following up on\. Let's finalize the Coorg homestay booking\./i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/<svg/i)).not.toBeInTheDocument();
    expect(screen.getByText("Suggestion")).toBeInTheDocument();
    expect(screen.getByText("Commitment")).toBeInTheDocument();
    expect(screen.getByText(/Neha noted prices may go up after Wednesday\./i)).toBeInTheDocument();
    expect(screen.getByText("Sneha shares options tonight")).toBeInTheDocument();

    // Clicking follow-up sends previous turn in history
    fireEvent.click(screen.getByRole("button", { name: "Why this task?" }));
    await waitFor(() => {
      expect(askFamilyAssistantMock).toHaveBeenCalledTimes(2);
    });
    expect(askFamilyAssistantMock.mock.calls[1][2]).toEqual(
      expect.objectContaining({
        history: [
          expect.objectContaining({
            question: "Propose a best task.",
          }),
        ],
      }),
    );
    expect(await screen.findByText("Because prices may increase after Wednesday.")).toBeInTheDocument();
  });

  it("renders rich activity proposal card with instructions, rules, edit, and confirms creation", async () => {
    askFamilyAssistantMock.mockResolvedValueOnce({
      family_id: "fam-1",
      family_name: "The Sharmas",
      question: "We have 20 minutes. What can we do?",
      reply: "I have an idea for your group! How about a 20-minute Who Knows the Group Best challenge?",
      found_in_family_data: true,
      source_message_ids: [],
      sources: [],
      activity_proposal: {
        title: "Who Knows the Group Best",
        description: "Quick trivia challenge about favorite memories.",
        category: "general",
        activity_type: "quick_game",
        target_group_type: "family",
        duration_minutes: 20,
        materials: ["Paper"],
        participant_count: 6,
        difficulty: "easy",
        instructions: ["Write 3 fun questions", "Take turns guessing"],
        rules: ["No hints from others"],
        participation_mode: "remote",
        reason: "Great 20-minute bonding game everyone can play remotely.",
        activity_date: null,
        suggested_participant_ids: ["u1"],
        missing_fields: [],
        ready_to_confirm: true,
      },
      model_used: "sarvam-105b-conversations",
    });

    createFamilyActivityMock.mockResolvedValueOnce({
      id: "act-stage1",
      family_id: "fam-1",
      title: "Family Trivia Night",
      description: "Quick trivia challenge about favorite memories.",
      category: "general",
      activity_date: "2027-03-01",
      status: "proposed",
      created_by: "u1",
      participants: [],
    });

    renderAssistant();
    await screen.findByRole("heading", { name: /Family AI Assistant/i });

    const input = screen.getByLabelText(/Ask a question about your family/i);
    fireEvent.change(input, { target: { value: "We have 20 minutes. What can we do?" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));

    expect(await screen.findByText(/Proposed Activity: Who Knows the Group Best/i)).toBeInTheDocument();
    expect(screen.getByText(/Duration: 20 min/i)).toBeInTheDocument();
    expect(screen.getByText(/Participants: 6/i)).toBeInTheDocument();
    expect(screen.getByText(/Write 3 fun questions/i)).toBeInTheDocument();
    expect(screen.getByText(/No hints from others/i)).toBeInTheDocument();
    expect(screen.getByText(/Great 20-minute bonding game/i)).toBeInTheDocument();
    expect(createFamilyActivityMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /^Edit$/i }));
    fireEvent.change(screen.getByLabelText(/Edit proposed activity title/i), {
      target: { value: "Family Trivia Night" },
    });
    fireEvent.change(screen.getByLabelText(/Edit proposed activity date/i), {
      target: { value: "2027-03-01" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Confirm & Create Activity/i }));
    await waitFor(() => {
      expect(createFamilyActivityMock).toHaveBeenCalledWith(
        expect.objectContaining({
          family_id: "fam-1",
          title: "Family Trivia Night",
          activity_date: "2027-03-01",
        }),
      );
    });
    expect(await screen.findByText(/Created "Family Trivia Night"/i)).toBeInTheDocument();
  });

  it("renders game proposal, handles expired/failed execution, and confirms real game session", async () => {
    askFamilyAssistantMock.mockResolvedValueOnce({
      family_id: "fam-1",
      family_name: "The Sharmas",
      question: "Create a fun group game for us.",
      reply: "I have a fun game ready for The Sharmas!",
      found_in_family_data: true,
      source_message_ids: [],
      sources: [],
      proposal_id: "prop-game-1",
      game_proposal: {
        family_id: "fam-1",
        family_name: "The Sharmas",
        title: "Who Knows the Sharmas Best?",
        description: "Family trivia challenge",
        game_type: "who_knows_best",
        category: "bonding_game",
        difficulty: "easy",
        instructions: ["Join lobby"],
        rules: ["One guess per round"],
        total_rounds: 5,
        questions: [{ round_number: 1, prompt: "Q1?", options: ["A", "B"], correct_option_index: 0, explanation: "A", points: 100 }],
        model_used: "sarvam-105b-conversations",
      },
      model_used: "sarvam-105b-conversations",
    });

    executeProposalMock
      .mockRejectedValueOnce(new Error("Proposal expired"))
      .mockResolvedValueOnce({
        proposal_id: "prop-game-1",
        experience_type: "game",
        execution_status: "executed",
        message: "Game lobby 'Who Knows the Sharmas Best?' is ready!",
        created_id: "game-99",
        navigation_target: "/games/game-99",
      });

    renderAssistant();
    await screen.findByRole("heading", { name: /Family AI Assistant/i });
    expect(screen.getByRole("button", { name: /Speak message/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Create a fun group game for us." }));
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));

    expect(await screen.findByText(/Game Proposal: Who Knows the Sharmas Best\?/i)).toBeInTheDocument();
    expect(executeProposalMock).not.toHaveBeenCalled();

    // First confirm fails -> shows error, no fake success
    fireEvent.click(screen.getByRole("button", { name: /Confirm & Open Game Lobby/i }));
    expect(await screen.findByText(/Proposal expired/i)).toBeInTheDocument();

    // Second confirm succeeds
    fireEvent.click(screen.getByRole("button", { name: /Confirm & Open Game Lobby/i }));
    await waitFor(() => {
      expect(executeProposalMock).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText(/Open Game Lobby/i)).toBeInTheDocument();
  });

  it("renders proactive banner, preferences drawer, and fictional collaborative story flow", async () => {
    getProactiveMock.mockResolvedValueOnce({
      family_id: "fam-1",
      suggestion: {
        suggestion_key: "activity:bonding:2026-12-26",
        experience_type: "activity",
        title: "Plan a 20-minute bonding activity",
        message: "How about a quick bonding game?",
        rationale: "Prioritized for your group.",
        suggested_prompt: "Tell us a fun collaborative story.",
        is_fictional: false,
      },
    });
    sendProactiveFeedbackMock.mockResolvedValueOnce({ status: "dismissed", suggestion_key: "activity:bonding:2026-12-26" });
    getPreferencesMock.mockResolvedValueOnce({
      user_id: "u1",
      family_id: "fam-1",
      preferred_language: "en-IN",
      interests: ["trivia"],
      favorite_games: [],
      favorite_activities: [],
      preferred_categories: [],
      communication_style: "warm",
      storytelling_preferences: [],
      preferred_duration_minutes: 20,
      participation_mode: "hybrid",
      proactive_enabled: false,
      suggestion_frequency: "balanced",
      quiet_hours_start: null,
      quiet_hours_end: null,
      notification_opt_in: true,
      cooldown_hours: 24,
    });
    updatePreferencesMock.mockResolvedValueOnce({
      user_id: "u1",
      family_id: "fam-1",
      preferred_language: "en-IN",
      interests: ["trivia", "cooking"],
      favorite_games: [],
      favorite_activities: [],
      preferred_categories: [],
      communication_style: "warm",
      storytelling_preferences: [],
      preferred_duration_minutes: 20,
      participation_mode: "hybrid",
      proactive_enabled: true,
      suggestion_frequency: "balanced",
      quiet_hours_start: null,
      quiet_hours_end: null,
      notification_opt_in: true,
      cooldown_hours: 24,
    });
    askFamilyAssistantMock.mockResolvedValueOnce({
      family_id: "fam-1",
      family_name: "The Sharmas",
      question: "Tell us a fun collaborative story.",
      reply: "Once upon a rainy evening...",
      found_in_family_data: true,
      source_message_ids: [],
      sources: [],
      proposal_id: "prop-story-1",
      story_proposal: {
        action: "create",
        title: "The Lantern of Coorg",
        premise: "A fictional mystery.",
        genre: "mystery",
        tone: "warm",
        chapter_number: 1,
        content: "Once upon a rainy evening...",
        twist_prompt: "Who left the lantern?",
        is_fictional: true,
        ready_to_confirm: true,
      },
      model_used: "sarvam-105b-conversations",
    });

    renderAssistant();
    expect(await screen.findByText(/Plan a 20-minute bonding activity/i)).toBeInTheDocument();

    // Dismiss proactive banner
    fireEvent.click(screen.getByRole("button", { name: /^Dismiss$/i }));
    await waitFor(() => {
      expect(sendProactiveFeedbackMock).toHaveBeenCalledWith(
        expect.objectContaining({ action: "dismissed" }),
      );
    });

    // Open Preferences drawer, edit, and save
    fireEvent.click(screen.getByRole("button", { name: /Preferences/i }));
    expect(await screen.findByText(/Experience Preferences/i)).toBeInTheDocument();
    const interestsInput = await screen.findByPlaceholderText(/cooking, trivia/i);
    fireEvent.change(interestsInput, { target: { value: "trivia, cooking" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Preferences/i }));
    expect(await screen.findByText(/Preferences saved\./i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Close preferences/i }));

    // Generate fictional story proposal
    fireEvent.click(screen.getByRole("button", { name: "Tell us a fun collaborative story." }));
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));
    expect(await screen.findByText(/Fictional Collaborative Story: The Lantern of Coorg/i)).toBeInTheDocument();
  });
});
