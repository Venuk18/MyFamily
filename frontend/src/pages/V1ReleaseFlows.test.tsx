import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FloatingCompanion } from "../components/FloatingCompanion";
import { FamilyAssistantPage } from "./FamilyAssistantPage";

const listFamiliesMock = vi.fn();
const listFamilyMembersMock = vi.fn();
const getProactiveSuggestionMock = vi.fn();
const listProactiveConversationsMock = vi.fn();
const getProactiveConversationMessagesMock = vi.fn();
const askFamilyAssistantMock = vi.fn();
const getProactiveHomeBriefMock = vi.fn();

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "u1", email: "arjun@example.com", user_metadata: { full_name: "Arjun Sharma" } },
  }),
}));

vi.mock("../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../lib/api")>("../lib/api");
  return {
    ...actual,
    listFamilies: (...args: unknown[]) => listFamiliesMock(...args),
    listFamilyMembers: (...args: unknown[]) => listFamilyMembersMock(...args),
    getProactiveSuggestion: (...args: unknown[]) => getProactiveSuggestionMock(...args),
    listProactiveConversations: (...args: unknown[]) => listProactiveConversationsMock(...args),
    getProactiveConversationMessages: (...args: unknown[]) => getProactiveConversationMessagesMock(...args),
    askFamilyAssistant: (...args: unknown[]) => askFamilyAssistantMock(...args),
    getProactiveHomeBrief: (...args: unknown[]) => getProactiveHomeBriefMock(...args),
  };
});

describe("V1 Release Persistence & Floating Companion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listFamiliesMock.mockResolvedValue([
      { id: "fam-1", name: "The Sharmas", role: "owner", member_count: 4, kind: "family" },
    ]);
    listFamilyMembersMock.mockResolvedValue([
      { user_id: "u1", full_name: "Arjun Sharma", email: "arjun@example.com", role: "owner" },
    ]);
    getProactiveSuggestionMock.mockResolvedValue({ family_id: "fam-1", suggestion: null });
    listProactiveConversationsMock.mockResolvedValue([]);
    getProactiveHomeBriefMock.mockResolvedValue({
      family_id: "fam-1",
      family_name: "The Sharmas",
      total_unread_messages: 0,
      headline: "Paused",
      primary_action: "assistant",
      dismiss_key: "k0",
      suppressed_reason: "proactive_disabled",
    });
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("restores Family Assistant conversation history from backend after unmount/remount", async () => {
    getProactiveConversationMessagesMock.mockResolvedValue([
      {
        id: "m1",
        conversation_id: "ac-1",
        family_id: "fam-1",
        sender_type: "user",
        sender_name: "You",
        content: "What are our weekend plans?",
        delivery_status: "read",
        created_at: "2026-12-27T10:00:00Z",
      },
      {
        id: "m2",
        conversation_id: "ac-1",
        family_id: "fam-1",
        sender_type: "assistant",
        sender_name: "MyFamily Assistant",
        content: "Everyone planned a family dinner on Saturday at 7 PM.",
        delivery_status: "read",
        created_at: "2026-12-27T10:00:01Z",
      },
    ]);

    const qc1 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view1 = render(
      <QueryClientProvider client={qc1}>
        <MemoryRouter>
          <FamilyAssistantPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/Everyone planned a family dinner on Saturday at 7 PM\./i)).toBeInTheDocument();
    view1.unmount();

    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc2}>
        <MemoryRouter>
          <FamilyAssistantPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/Everyone planned a family dinner on Saturday at 7 PM\./i)).toBeInTheDocument();
  });

  it("renders FloatingCompanion, opens quick panel, and sends quick question", async () => {
    askFamilyAssistantMock.mockResolvedValue({
      family_id: "fam-1",
      family_name: "The Sharmas",
      question: "Quick idea?",
      reply: "Try 3D Rock-Paper-Scissors!",
      found_in_family_data: true,
      source_message_ids: [],
      sources: [],
      findings: [],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <FloatingCompanion />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const orbBtn = await screen.findByRole("button", { name: /Open MyFamily AI Companion/i });
    fireEvent.pointerDown(orbBtn, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerUp(orbBtn, { pointerId: 1, clientX: 100, clientY: 100 });

    expect(await screen.findByRole("dialog", { name: /MyFamily AI Companion/i })).toBeInTheDocument();
    const input = screen.getByPlaceholderText(/Ask The Sharmas AI/i);
    fireEvent.change(input, { target: { value: "Quick idea?" } });
    fireEvent.click(screen.getByRole("button", { name: /Send quick question/i }));

    await waitFor(() => {
      expect(screen.getByText(/Try 3D Rock-Paper-Scissors!/i)).toBeInTheDocument();
    });
  });

  it("shows proactive home brief popup on login and dismisses cleanly without repeating", async () => {
    getProactiveHomeBriefMock.mockResolvedValue({
      family_id: "fam-1",
      family_name: "The Sharmas",
      total_unread_messages: 5,
      headline: "You have 5 unread messages. Want me to catch you up?",
      primary_action: "catchup",
      dismiss_key: "home_brief:unread:5",
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <FloatingCompanion />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByText(/You have 5 unread messages\. Want me to catch you up\?/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Catch Up/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /View Messages/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Dismiss home assistant popup/i }));
    await waitFor(() => {
      expect(
        screen.queryByText(/You have 5 unread messages\. Want me to catch you up\?/i),
      ).not.toBeInTheDocument();
    });
  });
});
