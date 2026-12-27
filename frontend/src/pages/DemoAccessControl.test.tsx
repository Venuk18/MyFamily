import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HomePage } from "./HomePage";
import { LoginPage } from "./LoginPage";

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: null,
    isConfigured: true,
    signIn: vi.fn(),
  }),
}));

describe("Production Demo & Dev Switcher Removal", () => {
  afterEach(() => {
    cleanup();
  });

  it("hides Explore Demo and Dev Switcher on HomePage and LoginPage", () => {
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );
    expect(screen.queryByText(/Explore Demo/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Dev Account Switcher/i)).not.toBeInTheDocument();
    cleanup();

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    expect(screen.queryByText(/Explore Demo/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Dev Account Switcher/i)).not.toBeInTheDocument();
  });
});
