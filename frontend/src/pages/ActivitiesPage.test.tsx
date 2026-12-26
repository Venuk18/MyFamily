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

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1", email: "arjun@example.com" }, loading: false }),
}));

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    listFamilies: (...args: unknown[]) => listFamiliesMock(...args),
    listFamilyActivities: (...args: unknown[]) => listActivitiesMock(...args),
    listFamilyMembers: (...args: unknown[]) => listMembersMock(...args),
    createFamilyActivity: (...args: unknown[]) => createActivityMock(...args),
    respondToActivityInvitation: (...args: unknown[]) => respondRsvpMock(...args),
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
    expect(await screen.findByText(/Participants \(2\)/i)).toBeInTheDocument();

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
});
