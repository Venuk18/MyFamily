# Milestone 1 architecture

- `frontend/` is a Vite-powered React single-page application. React Router
  handles the initial dashboard and clearly labeled future-module pages.
- TanStack Query fetches the backend health endpoint; Zustand owns responsive
  navigation state.
- `backend/app/` is the FastAPI service. The health endpoint is the first
  versioned-service surface; domain APIs and authentication are later milestones.
- `database/` is intentionally empty until the family/authentication milestone.

The family cards currently use visibly labeled preview content. They are not
connected to a database and should not be treated as family messages or events.
