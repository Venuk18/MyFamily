import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { TasksPage } from "./TasksPage";

const listFamiliesMock = vi.fn();
const listTasksMock = vi.fn();
const listMembersMock = vi.fn();
const listActivitiesMock = vi.fn();
const listNotificationsMock = vi.fn();
const createTaskMock = vi.fn();
const completeTaskMock = vi.fn();

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1", email: "arjun@example.com" }, loading: false }),
}));

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    listFamilies: (...args: unknown[]) => listFamiliesMock(...args),
    listFamilyTasks: (...args: unknown[]) => listTasksMock(...args),
    listFamilyMembers: (...args: unknown[]) => listMembersMock(...args),
    listFamilyActivities: (...args: unknown[]) => listActivitiesMock(...args),
    listMyNotifications: (...args: unknown[]) => listNotificationsMock(...args),
    createFamilyTask: (...args: unknown[]) => createTaskMock(...args),
    completeFamilyTask: (...args: unknown[]) => completeTaskMock(...args),
  };
});

function renderTasks() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("TasksPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    listFamiliesMock.mockResolvedValue([
      { id: "fam-1", name: "The Sharmas", kind: "family", created_by: "u1", role: "owner", member_count: 2 },
    ]);
    listMembersMock.mockResolvedValue([
      { id: "m1", family_id: "fam-1", user_id: "u1", role: "owner", full_name: "Arjun Sharma", email: "a@x.com" },
      { id: "m2", family_id: "fam-1", user_id: "u2", role: "member", full_name: "Priya Sharma", email: "p@x.com" },
    ]);
    listActivitiesMock.mockResolvedValue([]);
    listNotificationsMock.mockResolvedValue([]);
    listTasksMock.mockResolvedValue({
      counts: { total: 1, pending: 1, in_progress: 0, completed: 0, overdue: 0 },
      items: [
        {
          id: "t1",
          family_id: "fam-1",
          title: "Buy groceries",
          description: "Milk and fruit",
          created_by: "u1",
          created_by_name: "Arjun Sharma",
          assigned_to: "u2",
          assigned_to_name: "Priya Sharma",
          due_date: "2028-01-10",
          priority: "high",
          status: "pending",
          is_overdue: false,
        },
      ],
    });
  });

  it("renders dashboard counts, task list, search, and completes a task", async () => {
    completeTaskMock.mockResolvedValueOnce({
      id: "t1",
      family_id: "fam-1",
      title: "Buy groceries",
      status: "completed",
      priority: "high",
      created_by: "u1",
      created_by_name: "Arjun Sharma",
      is_overdue: false,
    });

    renderTasks();

    expect(await screen.findByRole("heading", { name: /Family Tasks/i })).toBeInTheDocument();
    expect(await screen.findByText("Buy groceries")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Complete Buy groceries/i }));
    await waitFor(() => {
      expect(completeTaskMock).toHaveBeenCalledWith("t1");
    });

    // Search triggers query with search term
    const search = screen.getByLabelText(/Search tasks/i);
    fireEvent.change(search, { target: { value: "electricity" } });
    await waitFor(() => {
      expect(listTasksMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ familyId: "fam-1", q: "electricity" }),
      );
    });
  });

  it("opens create modal and creates an assigned task", async () => {
    createTaskMock.mockResolvedValueOnce({
      id: "t2",
      family_id: "fam-1",
      title: "Pay electricity bill",
      status: "pending",
      priority: "medium",
      created_by: "u1",
      created_by_name: "Arjun Sharma",
      is_overdue: false,
    });

    renderTasks();
    await screen.findByText("Buy groceries");

    fireEvent.click(screen.getByRole("button", { name: /New Task/i }));
    fireEvent.change(screen.getByPlaceholderText(/e\.g\. Buy groceries/i), {
      target: { value: "Pay electricity bill" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create Task/i }));

    await waitFor(() => {
      expect(createTaskMock).toHaveBeenCalledWith(
        expect.objectContaining({
          family_id: "fam-1",
          title: "Pay electricity bill",
        }),
      );
    });
  });
});
