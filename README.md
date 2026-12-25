# My Family

A private, AI-powered family communication platform. This repository currently
contains the Milestone 1 foundation: a responsive dashboard preview and a
FastAPI health endpoint. Authentication, family data, chat, and AI integrations
are intentionally not implemented yet.

## Project layout

```text
frontend/   React, TypeScript, Vite, Tailwind CSS
backend/    FastAPI application and health endpoint test
database/   Reserved for Supabase migrations in a later milestone
docs/       Architecture notes
```

## Prerequisites

- Node.js 20.19+ or 22.12+
- Python 3.10+

## Local setup

From the repository root, copy `.env.example` to `.env` with
`Copy-Item .env.example .env` and adjust values if needed. The default frontend
API URL and backend CORS origin work for local development.

### Frontend

In PowerShell, from the repository root:

```powershell
Set-Location .\frontend
npm install
npm run dev
```

Open the URL printed by Vite (normally `http://localhost:5173`).

### Backend

In a second PowerShell window, from the repository root:

```powershell
Set-Location .\backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8000 --env-file ..\.env
```

Check `http://localhost:8000/health` or the interactive API docs at
`http://localhost:8000/docs`.

To run the backend test from `backend/` after installing requirements:

```powershell
python -m pytest
```

## Configuration

| Variable | Used by | Purpose |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Frontend | Base URL for the FastAPI service |
| `APP_ENV` | Backend | Runtime environment label |
| `FRONTEND_ORIGIN` | Backend | Allowed browser origin for local CORS |
| `SARVAM_API_KEY` | Backend only, future | Sarvam API credential |
| `SUPABASE_URL` | Backend only, future | Supabase project URL |
| `SUPABASE_ANON_KEY` | Backend only, future | Supabase public API key |
| `SUPABASE_SERVICE_ROLE_KEY` | Backend only, future | Privileged Supabase key; never expose to the frontend |

The dashboard's family activity and event cards are explicitly labeled preview
content. The service status is fetched from the running backend; no family
content is currently persisted or presented as live data.

## API

- `GET /health` — returns the service status and environment label.
- `GET /docs` — FastAPI's interactive API documentation.

## Database

The `database/` directory is reserved for Supabase SQL migrations. No database
or authentication integration is configured in Milestone 1.
