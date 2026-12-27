# MyFamily

**MyFamily** is an AI-powered social bonding platform designed to bring families and close friend groups closer together — combining private real-time messaging, an autonomous AI companion, Catch-Up summaries, multiplayer games, shared activities, collaborative storytelling, and multilingual voice communication.

---

## Live Demo & Production Links

- **Live Web App (Vercel):** https://my-family-delta-three.vercel.app
- **Production Backend API (Render):** https://myfamily-3ish.onrender.com
- **API Docs (Swagger UI):** https://myfamily-3ish.onrender.com/docs
- **GitHub Repository:** https://github.com/Venuk18/MyFamily

---

## Key Implemented Features

### 1. Authentication & Group Management
- **Supabase Auth:** Signup, login, logout, session persistence, and forgot/reset password flows.
- **Profiles & Shareable User ID:** Unique `@username` validation, preferred language selection, and a copyable MyFamily User ID for starting direct chats.
- **Families & Friends Groups:** Create separate family and friends spaces, generate secure invitation links, and manage members with role-based access (`owner`, `admin`, `member`).

### 2. Individual & Group Messaging
- **WhatsApp-Style Messaging:** Unified chat workspace with conversation filters (`All`, `Unread`, `Groups`, `Direct`), unread badges, last-message previews, date separators, and read receipts.
- **New Chat via User ID:** Look up registered users by exact MyFamily User ID or `@username` (`GET /api/profiles/lookup`), reuse existing 1:1 threads, and prevent self-messaging or private data exposure.
- **Realtime Sync:** Live message delivery and read-status updates powered by Supabase Realtime.

### 3. Persistent AI Family Companion
- **Always-Accessible Companion:** App-level draggable floating AI companion (`FloatingCompanion`) across authenticated routes plus the dedicated Companion Studio (`/assistant`).
- **Persistent History:** Conversations and structured proposals persist in PostgreSQL (`assistant_conversations`, `assistant_messages`) across route changes, browser refreshes, and re-login.
- **Actionable Orchestration:** Intent classification, authorized context retrieval, and server-stored proposals requiring explicit user confirmation before creating games, activities, tasks, or stories.

### 4. Catch-Up AI & Collaborative Storytelling
- **Catch-Up AI:** Summarizes missed group chats into Quick Catch-Up, Detailed Timeline, Important Updates, and Ask AI with clickable source references linking directly to original messages.
- **Deep Storytelling:** Co-write multi-chapter fictional stories (`family_stories`, `family_story_chapters`) with AI continuations and twist prompts, clearly separated from verified family memories.

### 5. Interactive Activities & Multiplayer Games
- **Activities:** Create open or invite-only activities, RSVP (`accepted`/`declined`), post ideas/notes/completions, and tally live group votes (`activity_contributions`).
- **Multiplayer Games:** AI-generated multi-mechanic games (multiple-choice, voting, player nomination, creative text responses) with countdown timers, pause/resume, live leaderboards, and podium results, plus **3D Rock-Paper-Scissors Arena** and **3D Mystery Spin Wheel** rooms (solo or multiplayer).

### 6. Proactive AI Experiences
- **Respectful Proactive Engine:** Opt-in triggers (inactivity, weekly weekend plans, unread catch-ups, open activity opportunities, personal interests, AI surprises) that deliver direct assistant check-ins.
- **User Autonomy & Scheduling:** Timezone-aware quiet hours, cooldowns, daily/weekly caps, snooze, `Useful`/`Not Useful` feedback, pause controls, and a distributed-locked scheduler (`proactive_scheduler_runs`).

### 7. Voice & Multilingual Accessibility
- **Speech-to-Text (STT):** Microphone recorder (`POST /api/voice/transcribe` via Sarvam `saaras:v4`) converts speech into editable message drafts.
- **Text-to-Speech (TTS):** On-demand message playback (`POST /api/voice/synthesize` via Sarvam `bulbul:v4-flash`) in the message's original language.
- **Optional Translation:** On-demand translation (`POST /api/voice/translate` via Sarvam `mayura:v1`) across 11 Indian languages + English while preserving original messages.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS, TanStack React Query, Zustand, Framer Motion, Lucide React, `@supabase/supabase-js`, PWA (`manifest.webmanifest`) |
| **Backend** | Python, FastAPI, Uvicorn, Pydantic, `httpx`, `python-dotenv`, `python-multipart`, `supabase` Python SDK |
| **Database & Auth** | Supabase PostgreSQL, Supabase Auth, Row Level Security (RLS), Supabase Realtime |
| **AI & Voice** | Sarvam AI (`sarvam-105b-conversations`, `saaras:v4`, `bulbul:v4-flash`, `mayura:v1`) |
| **Testing** | Pytest (backend), Vitest + Testing Library + jsdom (frontend) |

---

## Architecture Overview

```text
frontend/                  React + TypeScript + Vite mobile-first SPA & PWA
  src/components/          CompanionOrb, FloatingCompanion, VoiceMicRecorder, 3D Game Rooms
  src/features/            Catch-Up AI, Assistant Preferences, Story Library
  src/pages/               Dashboard, RealChat, FamilyAssistant, Games, Activities, Tasks, Auth
backend/                   FastAPI REST API & AI Orchestration
  app/routes/              profiles, families, invitations, conversations, activities,
                           games, tasks, catchup, assistant, voice, dev/demo
  app/services/            Sarvam AI client, Catch-Up, Games AI, Agent Orchestrator,
                           Planner, Executor, Proactive Companion & Distributed Scheduler
database/
  migrations/              Incremental Supabase SQL migrations (001 through 014)
```

---

## Local Development Setup

### Prerequisites
- **Node.js** 20.19+ or 22.12+
- **Python** 3.10+
- A **Supabase** project (with SQL migrations in `database/migrations/` applied in order `001`–`014`)
- A **Sarvam AI** API key

### 1. Environment Variables
From the repository root, copy `.env.example` to `.env` (and configure `frontend/.env` for Vite variables if running Vite from `frontend/`):

```powershell
Copy-Item .env.example .env
```

### 2. Backend (FastAPI)

In PowerShell from the repository root:

```powershell
Set-Location .\backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8000 --env-file ..\.env
```

Verify `http://localhost:8000/health` and `http://localhost:8000/docs`.

Run backend tests:

```powershell
python -m pytest -v
```

### 3. Frontend (Vite)

In a second PowerShell window from the repository root:

```powershell
Set-Location .\frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

Run frontend tests, type-check, and production build:

```powershell
npx vitest run --no-file-parallelism
npx tsc --noEmit
npm run build
```

---

## Environment Variables Reference

Use `.env.example` as a template. Replace placeholders with your own values locally and in your hosting dashboards.

### Frontend (`VITE_*` — public browser bundle)
| Variable | Purpose | Example |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Base URL of the FastAPI backend | `http://localhost:8000` |
| `VITE_SUPABASE_URL` | Supabase project URL | `https://your-project.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Supabase public anon key | `your-supabase-anon-key` |

### Backend (Server-side only)
| Variable | Purpose | Example |
| --- | --- | --- |
| `APP_ENV` | Runtime environment (`development` / `production`) | `production` |
| `FRONTEND_ORIGIN` | Allowed CORS origin for the deployed frontend | `https://my-family-delta-three.vercel.app` |
| `SUPABASE_URL` | Supabase project URL | `https://your-project.supabase.co` |
| `SUPABASE_ANON_KEY` | Supabase anon key for JWT verification | `your-supabase-anon-key` |
| `SUPABASE_SERVICE_ROLE_KEY` | Privileged Supabase service-role key | `your-service-role-key` |
| `SARVAM_API_KEY` | Sarvam AI subscription key | `your-sarvam-api-key` |
| `SARVAM_CHAT_MODEL` | Sarvam chat model identifier | `sarvam-105b-conversations` |
| `SARVAM_STT_MODEL` | Sarvam speech-to-text model | `saaras:v4` |
| `SARVAM_TTS_MODEL` | Sarvam text-to-speech model | `bulbul:v4-flash` |
| `SARVAM_TTS_SPEAKER` | Sarvam TTS default speaker voice | `simran_en_customer` |
| `SARVAM_TRANSLATE_MODEL` | Sarvam translation model | `mayura:v1` |
| `PROACTIVE_CRON_SECRET` | Secret header (`X-Cron-Secret`) for scheduled proactive runs | `your-cron-secret` |
| `ENABLE_PROACTIVE_SCHEDULER` | Optional in-process scheduler loop (`true` / `false`) | `false` |
| `DEMO_ALLOWED_EMAILS` | Optional comma-separated designated demo emails | `demo@example.com` |
| `DEMO_ALLOWED_USER_IDS` | Optional comma-separated designated demo user IDs | `uuid-1,uuid-2` |

---

## Deployment

- **Frontend (Vercel):** Deployed from `frontend/` (`npm run build` -> `dist/`). Set `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY` in Vercel project settings.
- **Backend (Render):** Deployed from `backend/` using Uvicorn (`uvicorn app.main:app --host 0.0.0.0 --port $PORT`). Configure `APP_ENV=production`, `FRONTEND_ORIGIN`, Supabase credentials, Sarvam AI credentials, and `PROACTIVE_CRON_SECRET` in Render environment variables.
- **Database (Supabase):** Apply migrations `001` through `014` in `database/migrations/` in order via the Supabase SQL Editor (see `database/README.md`).

---

## Privacy & Security Notice

- **Never commit secrets:** Do not commit `.env`, `.env.*` files, `SARVAM_API_KEY`, `PROACTIVE_CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, or `test_accounts.json` to Git.
- **Keep service-role keys strictly on the backend:** Never place `SUPABASE_SERVICE_ROLE_KEY` or `SARVAM_API_KEY` in any `VITE_*` frontend variable.
- **Data isolation:** All family, messaging, assistant, activity, game, and story endpoints enforce authentication, family membership checks, and PostgreSQL Row Level Security (RLS).
