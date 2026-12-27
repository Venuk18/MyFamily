import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { ActivitiesPage } from "./ActivitiesPage";

const listFamiliesMock = vi.fn();
const listActivitiesMock = vi.fn();
const listMembersMock = vi.fn();
const createActivityMock = vi.fn();
const respondRsvpMock = vi.fn();
const inviteParticipantsMock = vi.fn();
const listContributionsMock = vi.fn();
const addContributionMock = vi.fn();

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1", email: "arjun@example.com" }, loading: false }),
}));

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    listActivityContributions: (...args: unknown[]) => listContributionsMock(...args),
    addActivityContribution: (...args: unknown[]) => addContributionMock(...args),
    listFamilies: (...args: unknown[]) => listFamiliesMock(...args),
    listFamilyMembers: (...args: unknown[]) => listMembersMock(...args),
    listFamilyActivities: (...args: unknown[]) => listActivitiesMock(...args),
    createFamilyActivity: (...args: unknown[]) => createActivityMock(...args),
    respondToActivityInvitation: (...args: unknown[]) => respondRsvpMock(...args),
    inviteActivityParticipants: (...args: unknown[]) => inviteParticipantsMock(...args),
  };
});

function renderActivities() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ActivitiesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("ActivitiesPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    listContributionsMock.mockReset().mockResolvedValue([]);
    addContributionMock.mockReset();
    listFamiliesMock.mockResolvedValue([
      { id: "fam-1", name: "The Sharmas", kind: "family", created_by: "u1", role: "owner", member_count: 2 },
    ]);
    listMembersMock.mockResolvedValue([
      { id: "m1", family_id: "fam-1", user_id: "u1", role: "owner", full_name: "Arjun Sharma", email: "a@x.com" },
      { id: "m2", family_id: "fam-1", user_id: "u2", role: "member", full_name: "Priya Sharma", email: "p@x.com" },
    ]);
    listActivitiesMock.mockResolvedValue([
      {
        id: "act-1",
        family_id: "fam-1",
        title: "Sunday Family Dinner",
        description: "Dinner at home",
        category: "dinner",
        activity_date: "2028-01-10",
        start_time: "19:00",
        location: "Home",
        status: "proposed",
        created_by: "u2",
        participants: [
          { user_id: "u2", full_name: "Priya Sharma", rsvp_status: "accepted" },
          { user_id: "u1", full_name: "Arjun Sharma", rsvp_status: "pending" },
        ],
      },
    ]);
  });

  it("votes on a member idea through the contribution API", async () => {
    listContributionsMock.mockResolvedValue([
      { id: "idea-1", activity_id: "act-1", user_id: "u2", user_name: "Priya",
        contribution_type: "idea", content: "Bring dessert", created_at: "2028-01-01" },
    ]);
    addContributionMock.mockResolvedValue({ id: "vote-1" });
    renderActivities();
    fireEvent.click(await screen.findByRole("button", { name: /Sunday Family Dinner/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Vote" }));
    await waitFor(() => expect(addContributionMock).toHaveBeenCalledWith("act-1", {
      contribution_type: "vote", content: "Bring dessert", option_key: "bring dessert",
    }));
  });

  it("renders upcoming activities, pending invitations, and allows accepting", async () => {
    respondRsvpMock.mockResolvedValueOnce({
      id: "act-1",
      family_id: "fam-1",
      title: "Sunday Family Dinner",
      description: "Dinner at home",
      category: "dinner",
      activity_date: "2028-01-10",
      status: "proposed",
      created_by: "u2",
      participants: [
        { user_id: "u2", full_name: "Priya Sharma", rsvp_status: "accepted" },
        { user_id: "u1", full_name: "Arjun Sharma", rsvp_status: "accepted" },
      ],
    });

    renderActivities();

    expect(await screen.findByRole("heading", { name: /Family Activities/i })).toBeInTheDocument();
    expect(await screen.findByText(/My Invitations \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Upcoming Activities \(1\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Accept$/i }));
    await waitFor(() => {
      expect(respondRsvpMock).toHaveBeenCalledWith("act-1", "accepted");
    });
  });

  it("opens activity details and creates a new activity manually", async () => {
    createActivityMock.mockResolvedValueOnce({
      id: "act-2",
      family_id: "fam-1",
      title: "Picnic at Cubbon Park",
      description: "",
      category: "picnic",
      activity_date: "2028-02-01",
      status: "proposed",
      created_by: "u1",
      participants: [{ user_id: "u1", full_name: "Arjun Sharma", rsvp_status: "accepted" }],
    });

    renderActivities();
    await screen.findByText(/Upcoming Activities \(1\)/i);

    // Open details modal
    fireEvent.click(screen.getByRole("button", { name: /Sunday Family Dinner/i }));
    expect(await screen.findByText(/Participating Members \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Pending Invitations \(1\)/i)).toBeInTheDocument();

    // Open Create modal and submit
    fireEvent.click(screen.getByRole("button", { name: /Create Activity/i }));
    fireEvent.change(screen.getByPlaceholderText(/Sunday Family Dinner/i), {
      target: { value: "Picnic at Cubbon Park" },
    });
    const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2028-02-01" } });

    const submitBtns = screen.getAllByRole("button", { name: /Create Activity/i });
    fireEvent.click(submitBtns[submitBtns.length - 1]);

    await waitFor(() => {
      expect(createActivityMock).toHaveBeenCalledWith(
        expect.objectContaining({
          family_id: "fam-1",
          title: "Picnic at Cubbon Park",
          activity_date: "2028-02-01",
        }),
      );
    });
  });

  it("discovers activities by category, parses structured instructions/rules, and joins voluntarily", async () => {
    const structuredDesc = [
      "Fun 15-minute family trivia challenge.",
      "Duration: 15 min | Participants: 4 | Difficulty: easy | Mode: remote",
      "Materials: Paper, Pens",
      "Instructions:\n1. Write 3 questions\n2. Guess answers",
      "Rules:\n- No peeking",
      "Why this suits your group: Quick and fun for everyone.",
    ].join("\n\n");

    listActivitiesMock.mockResolvedValueOnce([
      {
        id: "act-game",
        family_id: "fam-1",
        title: "Who Knows the Family Best",
        description: structuredDesc,
        category: "general",
        activity_date: "2027-02-10",
        status: "confirmed",
        created_by: "u2",
        participants: [
          { user_id: "u2", full_name: "Priya Sharma", rsvp_status: "accepted" },
        ],
      },
      {
        id: "act-dinner",
        family_id: "fam-1",
        title: "Sunday Dinner",
        description: "Dinner at home",
        category: "dinner",
        activity_date: "2027-02-12",
        status: "proposed",
        created_by: "u2",
        participants: [],
      },
    ]);

    respondRsvpMock.mockResolvedValueOnce({
      id: "act-game",
      family_id: "fam-1",
      title: "Who Knows the Family Best",
      description: structuredDesc,
      category: "general",
      activity_date: "2027-02-10",
      status: "confirmed",
      created_by: "u2",
      participants: [
        { user_id: "u2", full_name: "Priya Sharma", rsvp_status: "accepted" },
        { user_id: "u1", full_name: "Arjun Sharma", rsvp_status: "accepted" },
      ],
    });

    renderActivities();
    expect(await screen.findByText("Who Knows the Family Best")).toBeInTheDocument();
    expect(screen.getByText("Sunday Dinner")).toBeInTheDocument();

    // Filter by Quick Games
    fireEvent.click(screen.getByRole("tab", { name: "Quick Games" }));
    expect(screen.getByText("Who Knows the Family Best")).toBeInTheDocument();
    expect(screen.queryByText("Sunday Dinner")).not.toBeInTheDocument();

    // Open details modal and verify parsed metadata
    fireEvent.click(screen.getByText("Who Knows the Family Best"));
    expect(await screen.findByText("Materials Required")).toBeInTheDocument();
    expect(screen.getByText("Paper, Pens")).toBeInTheDocument();
    expect(screen.getByText("Write 3 questions")).toBeInTheDocument();
    expect(screen.getByText("No peeking")).toBeInTheDocument();

    // Join activity from modal
    fireEvent.click(screen.getByRole("button", { name: /Join Activity/i }));
    await waitFor(() => {
      expect(respondRsvpMock).toHaveBeenCalledWith("act-game", "accepted");
    });
  });

  it("enforces invite-only restriction for non-invited members and allows post-creation invitations", async () => {
    listActivitiesMock.mockResolvedValueOnce([
      {
        id: "act-priv",
        family_id: "fam-1",
        title: "Secret Birthday Prep",
        description: "Invite-only planning",
        category: "birthday",
        activity_date: "2027-03-10",
        status: "proposed",
        participation_policy: "invite_only",
        created_by: "u1",
        participants: [{ user_id: "u1", full_name: "Arjun Sharma", rsvp_status: "accepted" }],
      },
      {
        id: "act-other-priv",
        family_id: "fam-1",
        title: "Priya's Invite-Only Craft",
        description: "Private session",
        category: "general",
        activity_date: "2027-03-11",
        status: "proposed",
        participation_policy: "invite_only",
        created_by: "u2",
        participants: [{ user_id: "u2", full_name: "Priya Sharma", rsvp_status: "accepted" }],
      },
    ]);

    inviteParticipantsMock.mockResolvedValueOnce({
      id: "act-priv",
      family_id: "fam-1",
      title: "Secret Birthday Prep",
      description: "Invite-only planning",
      category: "birthday",
      activity_date: "2027-03-10",
      status: "proposed",
      participation_policy: "invite_only",
      created_by: "u1",
      participants: [
        { user_id: "u1", full_name: "Arjun Sharma", rsvp_status: "accepted" },
        { user_id: "u2", full_name: "Priya Sharma", rsvp_status: "pending" },
      ],
    });

    renderActivities();
    expect(await screen.findByText("Priya's Invite-Only Craft")).toBeInTheDocument();

    // Non-invited member sees details of invite-only activity but cannot join
    fireEvent.click(screen.getByText("Priya's Invite-Only Craft"));
    expect(await screen.findByText(/This activity is invitation-only/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Join Activity/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Close details/i }));

    // Creator opens Invite Members from details modal and invites Priya
    fireEvent.click(screen.getByText("Secret Birthday Prep"));
    fireEvent.click(await screen.findByRole("button", { name: /Invite Members/i }));
    expect(await screen.findByText(/Already Invited \(1\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Select all/i }));
    fireEvent.click(screen.getByRole("button", { name: /Send Invitations \(1\)/i }));

    await waitFor(() => {
      expect(inviteParticipantsMock).toHaveBeenCalledWith("act-priv", ["u2"]);
    });
  });
});
