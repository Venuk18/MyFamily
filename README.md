# MyFamily — A Little Closer Every Day

> *Different generations. Different languages. One family, closer together.*

**MyFamily** is an AI-powered social bonding platform built with **Sarvam AI** that helps families and close friend groups stay connected across distance, busy schedules, and language barriers. It combines private real-time messaging, a proactive AI family companion, structured Catch-Up AI summaries, interactive polls, festival reminders, collaborative storytelling, 3D multiplayer games, and grandparent-accessible multilingual voice communication.

---

## Live Links

| Resource | URL |
| --- | --- |
| **Live Web App (Vercel)** | https://my-family-delta-three.vercel.app |
| **Production Backend API (Render)** | https://myfamily-3ish.onrender.com |
| **Interactive API Docs (Swagger UI)** | https://myfamily-3ish.onrender.com/docs |
| **GitHub Repository** | https://github.com/Venuk18/MyFamily |

---

## What MyFamily Does

Real family group chats suffer from three everyday problems: **unread message overload**, **generational/language barriers**, and **plans dying in scroll**. MyFamily solves all three in one calm, private space:

1. **Skip 100+ Unread Messages with Catch-Up AI:** Condenses chaotic threads into grounded **Quick Overview**, **Key Highlights**, **Decisions Made**, **Action Items**, **Upcoming Plans**, **Needs Your Attention**, and **Family Moments** — with clickable source chips jumping straight to the original message, period filters (`Today`, `Yesterday`, `Last 7 Days`, `Since Last Visit`), and **zero-unread recaps**.
2. **Every Generation, Every Language:** During signup (or anytime in Settings), users pick their preferred language across **11 live-verified Indian languages + English**. Incoming messages stay untouched in their original language while offering **on-demand/auto translation**, **atomic translate-first Text-to-Speech** (so a Telugu grandmother always hears the **Telugu translation**, never accidentally English!), **Easy Read mode (`0.75×` slower speech + larger text)**, and **Speech-to-Text microphone input** everywhere.
3. **Autonomous AI Family Companion (Asks Before Acting):** Available on `/assistant` and via the draggable `FloatingCompanion` across routes. It answers grounded family questions, detects commitments, drafts activities/tasks/games/stories as **server-stored proposals**, and **never writes to the database or invites anyone until the user confirms**.
4. **Proactive Celebrations, Polls & Shared Plans:** Maintains a 26-entry festival & occasion calendar (Sankranti, Diwali, Ugadi, Holi, Pongal, Onam, Christmas, New Year, birthdays, anniversaries) with moving year-specific dates, timezone-aware quiet hours, live family polls, and activity RSVPs (`Going`, `Maybe`, `Decline`).
5. **Play Together Anywhere:** Generates multiplayer AI trivia/party games with countdown timers, pause/resume, live leaderboards, and podium results — plus tactile WebGL **Three.js 3D Rock-Paper-Scissors Arena** and **3D Mystery Spin Wheel** rooms (solo or multiplayer).
6. **Private Real-Time Messaging:** WhatsApp-style chat workspace with `All` / `Unread` / `Groups` / `Direct` filters, replies, emoji reactions, read receipts, unread badges, pagination, and exact User ID / `@username` lookup.

---

## Sarvam AI Products & Models Used

Every core AI and multilingual voice capability in MyFamily is powered server-side by **Sarvam AI** (`SARVAM_API_KEY` stays strictly on the backend — never exposed to the browser):

| Sarvam Product / Model | Endpoint | Where MyFamily Uses It |
| --- | --- | --- |
| **`sarvam-105b-conversations`** (Chat Completions) | `/v2/chat/completions` | **Family AI Companion** (`/api/v1/assistant/chat`), **Catch-Up AI** structured summaries & Q&A (`/api/v1/conversations/{id}/catchup/*`), **AI Game Generation**, **Activity & Task Proposals**, and **Collaborative Storytelling** — all defaulting to the user's preferred language with JSON validation + bounded retry. |
| **`saaras:v4`** (Speech-to-Text) | `/speech-to-text` | **Microphone voice input** (`POST /api/voice/transcribe`) inside Messages, Catch-Up AI follow-up questions, Family AI Assistant (main composer & voice mode), and Floating Companion. Converts speech to editable text for review before sending; audio is never persisted. |
| **`bulbul:v4-flash`** (Text-to-Speech, default speaker `simran_en_customer`) | `/text-to-speech` | **On-demand spoken playback** (`POST /api/voice/synthesize` & `/api/voice/synthesize-text`) across **11 live-verified languages** (using canonical `od-IN` for Odia). Supports **atomic translate-first playback**, full **Catch-Up AI summary playback**, per-section Listen buttons, Play/Pause/Resume/Stop/Replay, `0.75×`/`1×`/`1.25×` speed, SHA-256 caching, and in-flight deduplication. |
| **`sarvam-translate:v1`** (Translate) | `/translate` | **Smart-routed family translation** (`POST /api/voice/translate` & translate-first TTS) automatically selected for **Indian↔Indian** pairs (e.g., Hindi→Telugu), **code-mixed Romanized messages** (Telugu-English / Hindi-English), **URL-bearing messages** (with placeholder masking so links & emojis remain verbatim), plus **Urdu (`ur-IN`)** and **Assamese (`as-IN`)** text translation. |
| **`mayura:v1`** (Translate) | `/translate` | Default configurable colloquial model (`SARVAM_TRANSLATE_MODEL=mayura:v1`) for simple English↔core Indian translations. |

### Verified Multilingual Capability Matrix (`GET /api/voice/languages`)

Verified against official `docs.sarvam.ai` documentation **and** live API probes (`200 OK` vs `400`) on the configured Sarvam API key:

| Language | Code | Detect | Translate | STT | TTS (`bulbul:v4-flash`) | Catch-Up & AI |
| --- | --- | :---: | :---: | :---: | :---: | :---: |
| English | `en-IN` | ✅ | ✅ | ✅ | ✅ | ✅ |
| Telugu (తెలుగు) | `te-IN` | ✅ | ✅ | ✅ | ✅ | ✅ |
| Hindi (हिन्दी) | `hi-IN` | ✅ | ✅ | ✅ | ✅ | ✅ |
| Tamil (தமிழ்) | `ta-IN` | ✅ | ✅ | ✅ | ✅ | ✅ |
| Kannada (ಕನ್ನಡ) | `kn-IN` | ✅ | ✅ | ✅ | ✅ | ✅ |
| Malayalam (മലയാളം) | `ml-IN` | ✅ | ✅ | ✅ | ✅ | ✅ |
| Bengali (বাংলা) | `bn-IN` | ✅ | ✅ | ✅ | ✅ | ✅ |
| Marathi (मराठी) | `mr-IN` | ✅ | ✅ | ✅ | ✅ | ✅ |
| Gujarati (ગુજરાતી) | `gu-IN` | ✅ | ✅ | ✅ | ✅ | ✅ |
| Punjabi (ਪੰਜਾਬੀ) | `pa-IN` | ✅ | ✅ | ✅ | ✅ | ✅ |
| Odia (ଓଡ଼ିଆ) | `od-IN`\* | ✅ | ✅ | ✅ | ✅ | ✅ |
| Assamese (অসমীয়া) | `as-IN` | — | ✅ (`sarvam-translate:v1`) | ✅ | Unavailable | ✅ |
| Urdu (اردو) | `ur-IN` | ✅ | ✅ (`sarvam-translate:v1`) | ✅ | Unavailable | ✅ |

*\*Odia uses Sarvam's canonical `od-IN` code (legacy `or-IN` inputs are normalized automatically).*

---

## Pre-Created Demo Accounts (For Judges & Testing)

A seeded multi-generational demo ecosystem (**The Sharma Family** + **The College Friends** + **Cousins & Youth Squad**) already exists with realistic conversations (English + Telugu), unread messages, festivals, live polls, activities, tasks, and games:

| Persona | Full Name | Username | Email | Password |
| --- | --- | --- | --- | --- |
| Father (Owner) | Rajesh Sharma | `rajesh` | `rajesh.dev@myfamily.local` | `MyFam!EiObPGsf2o1LffqW` |
| Mother (Admin) | Sunita Sharma | `sunita` | `sunita.dev@myfamily.local` | `MyFam!LRpM_1RVQG63MWjS` |
| Son (Working Prof.) | Arjun Sharma | `arjun` | `arjun.dev@myfamily.local` | `MyFam!DycMogUJNKYuENja` |
| Daughter | Priya Sharma | `priya` | `priya.dev@myfamily.local` | `MyFam!WrwCRM9sKrIH1Pv3` |
| Uncle | Amit Sharma | `amit` | `amit.dev@myfamily.local` | `MyFam!SD4ENHFeNt85aCWr` |
| Cousin (Student) | Ananya Sharma | `ananya` | `ananya.dev@myfamily.local` | `MyFam!TSN-oMPi7VbWjXce` |
| College Friend | Rahul Verma | `rahul` | `rahul.dev@myfamily.local` | `MyFam!UNV08KFbGkcyH3Ru` |
| College Friend | Karthik Reddy | `karthik` | `karthik.dev@myfamily.local` | `MyFam!OwLRih-kuyMCi6OB` |
| College Friend | Neha Kapoor | `neha` | `neha.dev@myfamily.local` | `MyFam!NGYSTL1N8xtAu67w` |
| College Friend | Sneha Iyer | `sneha` | `sneha.dev@myfamily.local` | `MyFam!25Oe1DTk9m-gppMr` |

> **Note:** All 10 pre-created demo accounts are isolated fictional accounts (not connected to any personal accounts) and currently have **Telugu (`te-IN`)** set as their preferred language so judges can immediately experience Telugu translations, Catch-Up AI summaries, and spoken playback. You can switch languages anytime in **Settings**, or create a fresh account in 15 seconds at `/register` with **no email confirmation required**. Please rotate these demo passwords after hackathon judging ends.

### Suggested 2-Minute Judge Walkthrough
1. **Sign in** as `arjun.dev@myfamily.local` (or register a new account and choose **Telugu**). Watch the animated beating-heart ECG preload screen sync groups, unread counts, and the AI companion.
2. **Messages (`/chat`):** Open a thread → switch language to **Telugu (`తెలుగు`)** → click **Translate** (original stays intact) → click **Listen** to hear **translated Telugu speech** (or toggle **Easy Read `0.75×`** for grandparent mode) → test the microphone icon beside Send.
3. **Catch-Up AI (`/catch-up`):** Pick `Main Family Group` → switch summary language to **Telugu** → view localized sections (`త్వరిత అవలోకనం`, `ముఖ్య విశేషాలు`, etc.) → click **Listen to Catch-Up (`క్యాచ్-అప్ వినండి`)** → ask a voice follow-up question via the mic → scroll down to **Festivals & Live Family Polls**.
4. **Family AI Assistant (`/assistant`):** Confirm the visible high-contrast circular microphone right beside **Ask** (desktop & mobile) → ask `"Create a family quiz"` or `"Suggest something fun for our group"` → notice the inline audience picker and explicit confirmation card before anything is saved.
5. **3D Games & Activities (`/games`, `/activities`):** Launch **Play Solo vs AI** in the **3D Rock-Paper-Scissors Arena** or **3D Mystery Spin Wheel**, and check Activities with `Going` / `Maybe` / `Decline` RSVPs.

---

## Architecture Overview

```mermaid
flowchart LR
  U["Browser / Mobile PWA\n(React 19 + TS + Vite 6 + Three.js)"]
  API["FastAPI Backend\n(Python + Pydantic + Uvicorn)"]
  DB["Supabase\n(Auth + PostgreSQL + RLS + Realtime)"]
  S["Sarvam AI\n(105B Chat · Saaras v4 · Bulbul v4 Flash · Translate)"]

  U -->|"HTTPS + Supabase JWT"| API
  U -->|"Auth & Realtime Subscriptions"| DB
  API -->|"Verified User + Membership Checks"| DB
  API -->|"Server-Side API Key Only"| S
```

```text
frontend/                  React 19 + TypeScript + Vite 6 mobile-first SPA & PWA
  src/components/          CompanionOrb, FloatingCompanion, VoiceMicRecorder,
                           MessageListenButton, MessageTranslateButton,
                           OccasionsPanel, PollsPanel, 3D Game Rooms (Three.js)
  src/features/            Catch-Up AI, Assistant Preferences, Story Library
  src/lib/                 api.ts, i18n.ts (11-language headings/labels), supabase.ts
  src/pages/               Dashboard, RealChat, RealCatchUp, FamilyAssistant,
                           Games, Activities, Tasks, FamilyMembers, Register, Profile
  src/store/               ttsPlayerStore.ts (speed, dedupe, atomic translate-first TTS)
backend/                   FastAPI REST API & AI Orchestration
  app/routes/              username_auth, profiles, families, invitations,
                           conversations, activities, games, tasks, catchup,
                           assistant, voice, occasions_polls, demo
  app/services/            sarvam.py (capability registry + smart routing),
                           catchup.py, festival_calendar.py, games_ai.py,
                           assistant/ (orchestrator, planner, executor, proactive)
  scripts/                 seed_dev_accounts.py, seed_demo_ecosystem.py
  tests/                   97 Pytest unit & integration tests
database/
  migrations/              Incremental Supabase SQL migrations (001 through 018)
```

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS, TanStack React Query, Zustand, Framer Motion, **Three.js** (3D rooms), Lucide React, `@supabase/supabase-js`, PWA |
| **Backend** | Python 3.10+, FastAPI, Uvicorn, Pydantic, `httpx`, `python-dotenv`, `python-multipart`, `supabase` Python SDK |
| **Database & Auth** | Supabase PostgreSQL, Supabase Auth, Row Level Security (RLS), Supabase Realtime |
| **AI & Voice** | Sarvam AI (`sarvam-105b-conversations`, `saaras:v4`, `bulbul:v4-flash`, `sarvam-translate:v1`, `mayura:v1`) |
| **Testing** | Pytest (backend — `97` passing), Vitest + Testing Library + jsdom (frontend — `47` passing) |

---

## How to Run Locally

### Prerequisites
- **Node.js** `20.19+` or `22.12+`
- **Python** `3.10+`
- A **Supabase** project (apply SQL migrations in `database/migrations/` in order `001`–`018`; see `database/README.md`)
- A **Sarvam AI** API key

### 1. Configure Environment Variables
From the repository root, copy `.env.example` to `.env` (and add the three `VITE_*` variables in `frontend/.env` as well if running Vite from `frontend/`):

```powershell
Copy-Item .env.example .env
```

### 2. Start the Backend (FastAPI)

```powershell
Set-Location .\backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8000 --env-file ..\.env
```

Verify `http://localhost:8000/health` and `http://localhost:8000/docs`.

### 3. Start the Frontend (Vite)

In a second PowerShell window from the repository root:

```powershell
Set-Location .\frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

### 4. Optional: Seed Local Demo Accounts & Ecosystem (`APP_ENV=development` only)

```powershell
Set-Location .\backend
.\.venv\Scripts\python.exe scripts\seed_dev_accounts.py --apply
.\.venv\Scripts\python.exe scripts\seed_demo_ecosystem.py --apply
```

Both scripts are **idempotent**, never overwrite existing passwords, never delete users, and write generated credentials to the gitignored `test_accounts.json`.

### 5. Run Verification Tests & Build

```powershell
# Backend
Set-Location .\backend
python -m pytest -v

# Frontend
Set-Location ..\frontend
npx vitest run --no-file-parallelism
npx tsc --noEmit
npm run build
```

---

## Environment Variables Reference

Use `.env.example` as a template. Replace placeholders locally and in your hosting dashboards.

### Frontend (`VITE_*` — public browser bundle)
| Variable | Purpose | Example |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Base URL of the FastAPI backend | `http://localhost:8000` |
| `VITE_SUPABASE_URL` | Supabase project URL | `https://your-project.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Supabase public anon key | `your-supabase-anon-key` |

### Backend (Server-side only — never put in `VITE_*`)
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
| `SARVAM_TRANSLATE_MODEL` | Sarvam colloquial translation model | `mayura:v1` |
| `PROACTIVE_CRON_SECRET` | Secret header (`X-Cron-Secret`) for scheduled proactive runs | `your-cron-secret` |
| `ENABLE_PROACTIVE_SCHEDULER` | Optional in-process scheduler loop (`true` / `false`) | `false` |
| `DEMO_ALLOWED_EMAILS` | Optional comma-separated designated demo emails | `demo@example.com` |
| `DEMO_ALLOWED_USER_IDS` | Optional comma-separated designated demo user IDs | `uuid-1,uuid-2` |

---

## Database Migrations (`database/migrations/`)

Run SQL migrations in order `001` through `018` in the Supabase SQL Editor (see `database/README.md`).
- **Notable graceful fallback:** `005_profile_preferred_language.sql` adds `profiles.preferred_language`; even before it is applied, MyFamily seamlessly persists user language preferences in `auth.users.user_metadata` and mirrors to `public.profiles` once the column exists.
- `016_game_wheel_spins.sql` and `017_activity_polls.sql` add optional spin-wheel history and standalone activity polls; `018_festivals_occasions_and_polls.sql` powers festivals, occasions, and live family polls.

---

## Deployment

- **Frontend (Vercel):** Deployed from `frontend/` (`npm run build` → `dist/`). Set `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`.
- **Backend (Render):** Deployed from `backend/` using Uvicorn (`uvicorn app.main:app --host 0.0.0.0 --port $PORT`). Configure `APP_ENV=production`, `FRONTEND_ORIGIN`, Supabase credentials, Sarvam AI credentials, and `PROACTIVE_CRON_SECRET`.
- **Database (Supabase):** Apply migrations `001`–`018` in order via the Supabase SQL Editor.

---

## Privacy & Security

- **Never commit secrets:** Do not commit `.env`, `.env.*`, `SARVAM_API_KEY`, `PROACTIVE_CRON_SECRET`, or `SUPABASE_SERVICE_ROLE_KEY` to Git. Rotate the public hackathon demo account passwords once judging concludes.
- **Backend-only AI & admin keys:** Never place `SUPABASE_SERVICE_ROLE_KEY` or `SARVAM_API_KEY` inside any `VITE_*` frontend variable.
- **Strict data isolation:** All family, messaging, translation, TTS, Catch-Up, assistant, activity, game, poll, and story endpoints verify Supabase JWT authentication, family/conversation membership, and PostgreSQL Row Level Security (RLS). Cross-user attempts return `403 Forbidden`.
- **No private data logging:** Private message text, transcripts, audio bytes, and API keys are never written to application logs.
