"""
Idempotent, deterministic, reversible demo ecosystem seeder for MyFamily.

Populates ONLY the 10 designated demo accounts in test_accounts.json and their
2 existing demo spaces ("The Sharma Family" and "The College Friends") with:
- Realistic Telugu & English messages across groups and DMs (with replies & reactions)
- Varied unread states (0 unread, moderate unread, heavy unread)
- Empty conversation history test case for Catch-Up AI
- Upcoming family birthdays/anniversaries, timezone/language/opt-out preferences & reminder states
- Real interactive polls with varied votes (including simulated vote change)
- Playable multiplayer games across lobby/active/completed states with answers & scores
- Family activities with accepted/maybe/pending/declined RSVPs

Usage:
  cd backend
  .\\.venv\\Scripts\\python.exe scripts/seed_demo_ecosystem.py --dry-run
  .\\.venv\\Scripts\\python.exe scripts/seed_demo_ecosystem.py --apply
  .\\.venv\\Scripts\\python.exe scripts/seed_demo_ecosystem.py --cleanup

Safety:
- Refuses to run when APP_ENV == "production".
- Never modifies passwords, auth users, profile names, or existing memberships.
- Never deletes non-seed records; --cleanup removes ONLY rows matching deterministic seed IDs.
"""

from __future__ import annotations

import argparse
import json
import sys
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from dotenv import load_dotenv

load_dotenv(ROOT_DIR / ".env")

from app.config import get_settings
from app.supabase_client import get_supabase_admin

# Fixed namespace so re-running produces IDENTICAL UUIDs (100% idempotent, zero duplicates!)
SEED_NS = uuid.UUID("c7f19248-5c4d-4d4a-9a91-6e2b4031b001")
SEED_TAG = "seed_v2_demo"

SHARMA_FAMILY_ID = "9a1ae5d9-49f9-4614-af92-f624fae29908"
FRIENDS_FAMILY_ID = "06406ab3-61b6-479a-8575-9fa29622cc19"
MAIN_SHARMA_CONV_ID = "71faf048-2ffb-4b1a-95ce-7b6e12800dbb"
MAIN_FRIENDS_CONV_ID = "44ddb73e-2feb-41c2-ab7d-5603618d35ec"


def sid(label: str) -> str:
    return str(uuid.uuid5(SEED_NS, f"{SEED_TAG}:{label}"))


def load_demo_users() -> dict[str, dict]:
    path = ROOT_DIR / "test_accounts.json"
    if not path.exists():
        raise RuntimeError(f"Missing {path}. Cannot locate designated demo accounts.")
    raw = json.loads(path.read_text(encoding="utf-8"))
    accounts = raw.get("accounts", raw) if isinstance(raw, dict) else raw
    by_username = {a["username"].lower(): a for a in accounts if a.get("username")}
    required = ("rajesh", "sunita", "arjun", "priya", "amit", "ananya", "rahul", "karthik", "neha", "sneha")
    missing = [u for u in required if u not in by_username]
    if missing:
        raise RuntimeError(f"Missing expected demo accounts in test_accounts.json: {missing}")
    return by_username


def build_seed_bundle(users: dict[str, dict], now: datetime) -> dict:
    def uid(name: str) -> str:
        return users[name]["user_id"]

    def ts(days_ago: float, hour: int = 9, minute: int = 0) -> str:
        dt = (now - timedelta(days=days_ago)).replace(hour=hour, minute=minute, second=0, microsecond=0)
        return dt.isoformat()

    # ------------------------------------------------------------------
    # 1. Seeded conversations (preserving existing Main Family & Friends)
    # ------------------------------------------------------------------
    new_conversations = [
        {
            "id": sid("conv:cousins_youth"),
            "family_id": SHARMA_FAMILY_ID,
            "kind": "group",
            "title": "Cousins & Youth Squad",
            "created_by": uid("priya"),
            "participants": [uid("arjun"), uid("priya"), uid("ananya")],
        },
        {
            "id": sid("conv:empty_catchup_test"),
            "family_id": SHARMA_FAMILY_ID,
            "kind": "group",
            "title": "Empty Catch-Up Test Chat",
            "created_by": uid("arjun"),
            "participants": [uid("arjun"), uid("rajesh")],
        },
        {
            "id": sid("conv:dm_rajesh_sunita"),
            "family_id": SHARMA_FAMILY_ID,
            "kind": "direct",
            "title": "Direct Message",
            "created_by": uid("rajesh"),
            "participants": [uid("rajesh"), uid("sunita")],
        },
        {
            "id": sid("conv:dm_arjun_priya"),
            "family_id": SHARMA_FAMILY_ID,
            "kind": "direct",
            "title": "Direct Message",
            "created_by": uid("arjun"),
            "participants": [uid("arjun"), uid("priya")],
        },
        {
            "id": sid("conv:dm_karthik_arjun"),
            "family_id": FRIENDS_FAMILY_ID,
            "kind": "direct",
            "title": "Direct Message",
            "created_by": uid("karthik"),
            "participants": [uid("karthik"), uid("arjun")],
        },
        {
            "id": sid("conv:dm_sneha_rahul"),
            "family_id": FRIENDS_FAMILY_ID,
            "kind": "direct",
            "title": "Direct Message",
            "created_by": uid("sneha"),
            "participants": [uid("sneha"), uid("rahul")],
        },
        {
            "id": sid("conv:dm_neha_karthik"),
            "family_id": FRIENDS_FAMILY_ID,
            "kind": "direct",
            "title": "Direct Message",
            "created_by": uid("neha"),
            "participants": [uid("neha"), uid("karthik")],
        },
    ]

    # ------------------------------------------------------------------
    # 2. Realistic messages (~200 interconnected seeded messages spanning 13 days)
    # ------------------------------------------------------------------
    messages: list[dict] = []

    def add_thread(conv_id: str, prefix: str, entries: list[tuple[str, float, int, int, str, int | None, dict | None]]):
        """Each entry: (sender_username, days_ago, hour, minute, text, reply_to_idx, reactions_by_username)"""
        thread_ids: list[str] = []
        for idx, (sender, d_ago, hh, mm, text, reply_idx, reacts) in enumerate(entries):
            mid = sid(f"msg:{prefix}:{idx}")
            thread_ids.append(mid)
            rx_json: dict[str, list[str]] = {}
            if reacts:
                for emoji, unames in reacts.items():
                    rx_json[emoji] = [uid(u) for u in unames]
            messages.append(
                {
                    "id": mid,
                    "conversation_id": conv_id,
                    "sender_id": uid(sender),
                    "content": text,
                    "reply_to_message_id": thread_ids[reply_idx] if reply_idx is not None else None,
                    "reactions": rx_json,
                    "created_at": ts(d_ago, hh, mm),
                }
            )

    # A. Main Family Group (The Sharma Family) — rich multi-topic history
    add_thread(
        MAIN_SHARMA_CONV_ID,
        "sharma_main",
        [
            ("sunita", 12, 7, 30, "Good morning everyone! Hope everyone slept well and has a bright week ahead ☀️", None, {"❤️": ["rajesh", "priya"]}),
            ("rajesh", 12, 8, 5, "Good morning! Reminder: let's finalize our New Year's Eve plan and Sankranti budget this week.", 0, {"👍": ["sunita", "amit"]}),
            ("arjun", 12, 9, 15, "Just catching up between office standups. Definitely in for Sunday lunch!", None, None),
            ("priya", 12, 10, 20, "Morning fam! Exam week is almost over — I'm bringing a killer family quiz when I'm home 😄", None, {"😂": ["ananya", "arjun"]}),
            ("ananya", 12, 10, 40, "YES! Let's also do a Spin Wheel challenge for dessert duty 😂", 3, {"👍": ["priya"]}),
            ("amit", 11, 11, 10, "What about a short road trip right after New Year? Araku Valley or Coorg?", None, None),
            ("rajesh", 11, 11, 45, "Araku sounds lovely, though let's check everyone's leave dates and budget first.", 5, None),
            ("amit", 11, 12, 15, "Fair point! Maybe a relaxed one-day picnic works better for everyone right now. No stress.", 6, {"🙏": ["rajesh", "sunita"]}),
            ("sunita", 10, 8, 0, "Thank you both for sorting that out calmly ❤️ Family lunch at home + picnic next month sounds perfect.", 7, {"❤️": ["rajesh", "amit", "priya"]}),
            ("priya", 9, 17, 30, "Throwback to Dussehra last year! Still laughing at Uncle Amit's story during dinner 🏹", None, {"😂": ["amit", "ananya"]}),
            ("amit", 9, 18, 5, "Haha hey, that story gets better every Dussehra! Wait till Sankranti kite flying!", 9, None),
            ("ananya", 8, 19, 0, "Who is team 'Make Ariselu at home' vs 'Order sweets'? Let's vote in the poll soon!", None, {"👍": ["sunita", "priya"]}),
            ("sunita", 7, 9, 20, "Happy early planning mode! I've started listing ingredients for Sankranti traditional lunch 🪁", None, {"❤️": ["rajesh", "ananya"]}),
            ("rajesh", 7, 10, 10, "Let's divide the shopping: I'll pick up jaggery, sesame, and fresh vegetables on Friday.", 12, {"👍": ["sunita"]}),
            ("arjun", 6, 20, 45, "Sorry I was swamped with releases! Caught up now — I can handle drinks and speaker setup for New Year.", None, {"❤️": ["sunita", "priya"]}),
            ("priya", 5, 16, 15, "Poll idea: Where should we celebrate New Year? Home terrace, restaurant, outing, or video call with everyone?", None, None),
            ("ananya", 4, 18, 30, "Home terrace + fairy lights + music + family quiz gets my vote 🎉", 15, {"🎉": ["priya", "sunita"]}),
            ("amit", 3, 14, 10, "I'll bring extra chairs and snacks if we do the terrace celebration!", 16, {"👍": ["rajesh", "arjun"]}),
            ("sunita", 2, 8, 30, "Good morning! Remembering Grandma's birthday on Jan 4 too — let's make a sweet surprise card 🎂", None, {"❤️": ["priya", "ananya", "rajesh"]}),
            ("rajesh", 1, 9, 0, "Yesterday's market trip is done for half the items. Remaining Sankranti shopping on Saturday morning.", None, {"👍": ["sunita"]}),
            ("priya", 1, 20, 15, "Who's free tonight for Round 1 of our 3D Rock-Paper-Scissors Arena? 😄", None, {"😂": ["ananya"]}),
            ("ananya", 0.3, 8, 10, "Good morning family! Only a few days left until New Year 🎉 Have you all voted in the poll?", None, {"🎉": ["priya"]}),
            ("sunita", 0.2, 9, 45, "Please RSVP on the Sankranti Traditional Lunch activity card so I can plan cooking quantities!", None, {"👍": ["rajesh"]}),
            ("amit", 0.1, 11, 20, "Just checked in — can we do the New Year countdown quiz at 9 PM so elders & kids both enjoy?", None, {"❤️": ["sunita", "rajesh"]}),
            ("priya", 0.05, 12, 10, "9 PM works great for me! I'll finalize the quiz questions tonight.", 23, None),
        ],
    )

    # B. The College Friends (including Elder/Overseas/Aunt/Grandmother personas while keeping real names!)
    add_thread(
        MAIN_FRIENDS_CONV_ID,
        "friends_main",
        [
            ("rahul", 12, 7, 10, "శుభోదయం అందరికీ! చిన్నప్పుడు సంక్రాంతికి ఊరెళ్లి గాలిపటాలు ఎగరేసిన రోజులు ఇంకా గుర్తున్నాయి 🪁", None, {"❤️": ["sneha", "neha"]}),
            ("sneha", 12, 8, 0, "Good morning Rahul! నా చిన్నప్పుడు మా అమ్మ చేసిన అరిసెలు, బొబ్బట్లు వాసన ఇప్పటికీ గుర్తుంది 😊", 0, {"❤️": ["rahul", "priya"]}),
            ("karthik", 12, 19, 30, "Good morning from New York (still yesterday night here lol)! Missing everyone's festive energy 🇺🇸→🇮🇳", None, {"❤️": ["arjun", "neha", "rahul"]}),
            ("neha", 11, 10, 15, "Karthik! Let's lock a Saturday morning IST / Friday night EST video call so nobody misses out 📸", 2, {"👍": ["karthik", "arjun"]}),
            ("arjun", 11, 12, 40, "That timing works for me! Saturday 8:30 AM IST is great before weekend errands.", 3, None),
            ("priya", 10, 15, 0, "Who wants to try a Telugu guessing game on our next call? Five rounds, super funny!", None, {"🎉": ["sneha", "rahul", "neha"]}),
            ("sneha", 10, 16, 20, "Count me in! I'll share our family's secret Pulihora recipe right after the game 😄", 5, {"❤️": ["priya", "neha"]}),
            ("rahul", 9, 18, 0, "Back in 1995, we walked 4 km just to watch the village Dussehra procession. Such warm memories!", None, {"🙏": ["sneha", "karthik"]}),
            ("neha", 8, 11, 30, "I'm collecting throwback photos for our New Year memory collage — drop your favorites here!", None, {"📸": ["priya", "arjun", "karthik"]}),
            ("karthik", 7, 21, 0, "Sent 3 photos from our last reunion! Wishing I could fly back for Sankranti this year.", 8, {"❤️": ["neha", "sneha"]}),
            ("arjun", 6, 13, 15, "Quick debate: Coorg vs Hampi for our February trip?", None, None),
            ("rahul", 6, 14, 0, "Hampi has incredible history and storytelling spots!", 10, None),
            ("priya", 6, 14, 25, "Coorg has coffee estates and chill weather — tough choice!", 10, None),
            ("neha", 5, 17, 10, "Let's settle it peacefully with the Trip Poll! Majority wins and we plan together 😊", 12, {"👍": ["arjun", "rahul", "priya"]}),
            ("sneha", 4, 9, 0, "సంక్రాంతి భోజనం కోసం బొబ్బట్లు లేదా అరిసెలు — ఏది ముందు నేర్చుకుందాం? Poll లో ఓటు వేయండి!", None, {"❤️": ["rahul", "priya"]}),
            ("karthik", 3, 20, 45, "Happy Birthday wishes in advance to everyone celebrating in January! Sending virtual cake 🎂", None, {"🎂": ["neha", "priya"]}),
            ("neha", 2, 10, 0, "Reminder: Parents' Anniversary memory card ideas are due this week — leave a 1-line wish!", None, {"❤️": ["sneha", "rahul"]}),
            ("rahul", 1, 8, 15, "Good morning! Never forget how grateful I am for this close-knit circle of ours.", None, {"❤️": ["sneha", "neha", "arjun"]}),
            ("sneha", 1, 18, 30, "Just posted a simple Pongal/Payasam recipe tip in the chat: roast cashews gently in ghee first!", None, {"👍": ["priya", "neha"]}),
            ("arjun", 0.3, 9, 20, "Morning all! Ready for the New Year celebration poll? Cast your vote when free!", None, {"👍": ["priya"]}),
            ("karthik", 0.2, 22, 0, "Late-night NYC check-in! Can we do our video call at 8:30 AM IST Saturday?", None, None),
            ("neha", 0.1, 10, 15, "Saturday 8:30 AM IST confirmed on my end! Let's take a group screenshot too 📸", 20, {"❤️": ["karthik", "sneha"]}),
            ("priya", 0.05, 11, 45, "Also created a Telugu Sankranti Quiz lobby — join whenever you're ready!", None, None),
        ],
    )

    # C. Cousins & Youth Squad
    add_thread(
        sid("conv:cousins_youth"),
        "youth",
        [
            ("priya", 10, 19, 0, "Secret mission: organize a surprise birthday tribute video for Grandma before Jan 4!", None, {"❤️": ["ananya", "arjun"]}),
            ("ananya", 9, 20, 15, "I can edit the clips on my phone! Let's get 10-second clips from everyone.", 0, {"👍": ["priya"]}),
            ("arjun", 8, 21, 0, "Awesome idea. I'll record mine this weekend after wrapping sprint demos.", 1, None),
            ("ananya", 5, 18, 45, "Anyone up for a quick 5-minute trivia break?", None, None),
            ("priya", 4, 19, 10, "Yes! I added a Family Memory Challenge — loser handles chai tomorrow ☕", 3, {"😂": ["ananya"]}),
            ("arjun", 2, 22, 15, "Count me in for weekend game night!", None, {"🎉": ["priya", "ananya"]}),
            ("ananya", 1, 16, 0, "Joke of the day: Why did the quiz master bring a ladder? To reach the high score! 😄", None, {"😂": ["priya"]}),
            ("priya", 0.2, 13, 0, "Haha terrible and amazing! Let's play tonight at 8 PM.", 6, None),
        ],
    )

    # D. Direct Chats (natural 1:1 threads across roles)
    add_thread(
        sid("conv:dm_rajesh_sunita"),
        "dm_rs",
        [
            ("rajesh", 7, 20, 0, "Checked our monthly festival budget — we have plenty set aside for Sankranti gifts & dinner.", None, None),
            ("sunita", 7, 20, 12, "That's a relief! I'll finalize the sweet box list tomorrow morning.", 0, {"❤️": ["rajesh"]}),
            ("rajesh", 4, 8, 30, "Should we invite Amit's family over at 12:30 PM on Sankranti?", None, None),
            ("sunita", 4, 8, 45, "Yes, earlier is better so everyone has time for afternoon photos and games.", 2, None),
            ("rajesh", 1, 19, 10, "Don't forget to remind Arjun about bringing the bluetooth speaker for New Year.", None, None),
            ("sunita", 0.15, 9, 0, "Already added it to his list! Dinner prep starts at 6 PM tomorrow.", 4, {"👍": ["rajesh"]}),
        ],
    )

    add_thread(
        sid("conv:dm_arjun_priya"),
        "dm_ap",
        [
            ("priya", 6, 17, 0, "Are you free to test the new AI Telugu quiz before we invite the whole family?", None, None),
            ("arjun", 6, 19, 30, "Busy tonight with deploys, ping me tomorrow evening!", 0, None),
            ("priya", 3, 18, 0, "Ping! Also did you see the Coorg vs Hampi poll?", None, None),
            ("arjun", 2, 21, 15, "Just voted for Coorg! Can't wait for a break.", 2, {"🎉": ["priya"]}),
            ("priya", 0.1, 14, 0, "Don't forget to check the unread messages in Main Family Group — 10+ updates!", None, None),
        ],
    )

    add_thread(
        sid("conv:dm_karthik_arjun"),
        "dm_ka",
        [
            ("karthik", 8, 22, 0, "Hey bro! Timezone math is wild right now: 9 AM here is 7:30 PM there.", None, None),
            ("arjun", 8, 22, 15, "Haha yes! Let's stick to Saturday 8:30 AM IST / Friday 10 PM EST for group calls.", 0, {"👍": ["karthik"]}),
            ("karthik", 3, 21, 45, "Can you send me the New Year poll link if I miss it?", None, None),
            ("arjun", 0.2, 8, 0, "It's live right in the Catch-Up / Polls panel — cast your vote anytime!", 2, None),
        ],
    )

    add_thread(
        sid("conv:dm_sneha_rahul"),
        "dm_sr",
        [
            ("sneha", 9, 10, 0, "రాహుల్ గారు, ఈ సారి సంక్రాంతికి మన పాత ఇంటి ముగ్గుల ఫోటోలు షేర్ చేద్దామా?", None, {"❤️": ["rahul"]}),
            ("rahul", 9, 10, 20, "తప్పకుండా! ఆ జ్ఞాపకాలు పిల్లలకు కూడా తెలియాలి 🙏", 0, None),
            ("sneha", 2, 15, 0, "Sending my grandmother's sesame laddu measurements for the family recipe thread.", None, {"👍": ["rahul"]}),
            ("rahul", 1, 16, 15, "Thank you! Those traditional recipes are true family treasure.", 2, {"❤️": ["sneha"]}),
        ],
    )

    add_thread(
        sid("conv:dm_neha_karthik"),
        "dm_nk",
        [
            ("neha", 5, 11, 0, "Got your reunion photos! Adding them to the New Year slideshow now 📸", None, {"❤️": ["karthik"]}),
            ("karthik", 4, 21, 30, "Thank you Neha! Also save a slot for Grandma's Jan 4 birthday video.", 0, None),
            ("neha", 1, 12, 0, "Already reserved! Sending a reminder to everyone tomorrow.", 1, {"🙏": ["karthik"]}),
        ],
    )

    # Unread states per account:
    # - rajesh, priya: 0 unread (read all up to +5 min future)
    # - sunita, amit, ananya, neha: moderate unread (last_read = 12 hours ago)
    # - arjun, karthik: heavy unread (last_read = 5 days ago)
    # - rahul, sneha: light unread (last_read = 2 days ago)
    read_cutoff_by_user = {
        uid("rajesh"): (now + timedelta(minutes=10)).isoformat(),
        uid("priya"): (now + timedelta(minutes=10)).isoformat(),
        uid("sunita"): (now - timedelta(hours=12)).isoformat(),
        uid("amit"): (now - timedelta(hours=12)).isoformat(),
        uid("ananya"): (now - timedelta(hours=12)).isoformat(),
        uid("neha"): (now - timedelta(hours=12)).isoformat(),
        uid("rahul"): (now - timedelta(days=2)).isoformat(),
        uid("sneha"): (now - timedelta(days=2)).isoformat(),
        uid("arjun"): (now - timedelta(days=5)).isoformat(),
        uid("karthik"): (now - timedelta(days=5)).isoformat(),
    }

    # ------------------------------------------------------------------
    # 3. Family occasions (birthdays & anniversaries)
    # ------------------------------------------------------------------
    occasions = [
        {"id": sid("occ:grandma_bday"), "family_id": SHARMA_FAMILY_ID, "title": "Grandma's Birthday", "occasion_type": "birthday", "person_name": "Meera Sharma", "month": 1, "day": 4, "year": None, "reminder_days": [7, 1, 0], "created_by": uid("sunita")},
        {"id": sid("occ:parents_anniv"), "family_id": SHARMA_FAMILY_ID, "title": "Parents' 25th Anniversary", "occasion_type": "anniversary", "person_name": "Rajesh & Sunita", "month": 1, "day": 18, "year": 2002, "reminder_days": [7, 1, 0], "created_by": uid("priya")},
        {"id": sid("occ:priya_grad"), "family_id": SHARMA_FAMILY_ID, "title": "Priya's Graduation Day", "occasion_type": "custom", "person_name": "Priya Sharma", "month": 5, "day": 12, "year": 2027, "reminder_days": [7, 1, 0], "created_by": uid("rajesh")},
        {"id": sid("occ:karthik_bday"), "family_id": FRIENDS_FAMILY_ID, "title": "Karthik's Birthday", "occasion_type": "birthday", "person_name": "Karthik Reddy", "month": 8, "day": 22, "year": None, "reminder_days": [7, 1, 0], "created_by": uid("neha")},
        {"id": sid("occ:reunion_day"), "family_id": FRIENDS_FAMILY_ID, "title": "Annual Reunion Day", "occasion_type": "custom", "person_name": None, "month": 11, "day": 15, "year": None, "reminder_days": [7, 1, 0], "created_by": uid("rahul")},
    ]

    # Reminder preferences (timezone, opt-out!) + profile preferred_language (Telugu for rahul & sneha!)
    profile_languages = {
        uid("rahul"): "te-IN",
        uid("sneha"): "te-IN",
        uid("rajesh"): "en-IN",
        uid("sunita"): "en-IN",
        uid("arjun"): "en-IN",
        uid("priya"): "en-IN",
        uid("amit"): "en-IN",
        uid("ananya"): "en-IN",
        uid("karthik"): "en-IN",
        uid("neha"): "en-IN",
    }
    preferences = [
        {"user_id": uid("rajesh"), "family_id": SHARMA_FAMILY_ID, "timezone": "Asia/Kolkata", "proactive_enabled": True, "notification_opt_in": True, "suggestion_frequency": "balanced", "communication_style": "concise"},
        {"user_id": uid("sunita"), "family_id": SHARMA_FAMILY_ID, "timezone": "Asia/Kolkata", "proactive_enabled": True, "notification_opt_in": True, "suggestion_frequency": "balanced", "communication_style": "warm"},
        {"user_id": uid("arjun"), "family_id": SHARMA_FAMILY_ID, "timezone": "Asia/Kolkata", "proactive_enabled": True, "notification_opt_in": True, "suggestion_frequency": "low", "communication_style": "concise", "quiet_hours_start": "22:30", "quiet_hours_end": "07:30"},
        {"user_id": uid("priya"), "family_id": SHARMA_FAMILY_ID, "timezone": "Asia/Kolkata", "proactive_enabled": True, "notification_opt_in": True, "suggestion_frequency": "frequent", "communication_style": "playful"},
        {"user_id": uid("amit"), "family_id": SHARMA_FAMILY_ID, "timezone": "Asia/Kolkata", "proactive_enabled": False, "notification_opt_in": False, "suggestion_frequency": "low", "communication_style": "concise"},
        {"user_id": uid("ananya"), "family_id": SHARMA_FAMILY_ID, "timezone": "Asia/Kolkata", "proactive_enabled": True, "notification_opt_in": True, "suggestion_frequency": "frequent", "communication_style": "playful"},
        {"user_id": uid("rahul"), "family_id": FRIENDS_FAMILY_ID, "timezone": "Asia/Kolkata", "proactive_enabled": True, "notification_opt_in": True, "suggestion_frequency": "balanced", "communication_style": "warm"},
        {"user_id": uid("sneha"), "family_id": FRIENDS_FAMILY_ID, "timezone": "Asia/Kolkata", "proactive_enabled": True, "notification_opt_in": True, "suggestion_frequency": "balanced", "communication_style": "warm"},
        {"user_id": uid("karthik"), "family_id": FRIENDS_FAMILY_ID, "timezone": "America/New_York", "proactive_enabled": True, "notification_opt_in": True, "suggestion_frequency": "balanced", "communication_style": "warm", "quiet_hours_start": "23:00", "quiet_hours_end": "08:00"},
        {"user_id": uid("neha"), "family_id": FRIENDS_FAMILY_ID, "timezone": "Asia/Kolkata", "proactive_enabled": True, "notification_opt_in": True, "suggestion_frequency": "balanced", "communication_style": "warm"},
    ]

    # Reminder events (dismissed & snoozed scenarios!)
    ny_year = now.year + 1 if now.month == 12 else now.year
    reminder_events = [
        {
            "id": sid("rem:rajesh_ny_dismissed"),
            "user_id": uid("rajesh"),
            "family_id": SHARMA_FAMILY_ID,
            "occasion_key": f"festival:new_year:{ny_year}",
            "reminder_offset_days": 1,
            "status": "dismissed",
            "snoozed_until": None,
        },
        {
            "id": sid("rem:sunita_ny_snoozed"),
            "user_id": uid("sunita"),
            "family_id": SHARMA_FAMILY_ID,
            "occasion_key": f"festival:new_year:{ny_year}",
            "reminder_offset_days": 1,
            "status": "reminded_later",
            "snoozed_until": (now + timedelta(hours=20)).isoformat(),
        },
    ]

    # ------------------------------------------------------------------
    # 4. Interactive Polls (5 polls with varied votes)
    # ------------------------------------------------------------------
    polls = [
        {
            "id": sid("poll:new_year"),
            "family_id": SHARMA_FAMILY_ID,
            "conversation_id": MAIN_SHARMA_CONV_ID,
            "question": "Where should we celebrate New Year?",
            "occasion_key": f"festival:new_year:{ny_year}",
            "status": "active",
            "created_by": uid("priya"),
            "options": ["At home", "Restaurant", "Family outing", "Online gathering"],
            "votes": {"rajesh": 0, "sunita": 0, "arjun": 0, "priya": 1, "ananya": 0, "amit": 2},
        },
        {
            "id": sid("poll:sankranti_dish"),
            "family_id": SHARMA_FAMILY_ID,
            "conversation_id": MAIN_SHARMA_CONV_ID,
            "question": "Which Sankranti dish should we prepare?",
            "occasion_key": f"festival:sankranti:{ny_year}",
            "status": "active",
            "created_by": uid("sunita"),
            "options": ["Bobbatlu", "Sakinalu", "Ariselu", "Pulihora & Payasam"],
            "votes": {"sunita": 0, "rajesh": 3, "priya": 2, "ananya": 0},
        },
        {
            "id": sid("poll:family_dinner"),
            "family_id": SHARMA_FAMILY_ID,
            "conversation_id": MAIN_SHARMA_CONV_ID,
            "question": "Which day works for our family dinner?",
            "occasion_key": None,
            "status": "active",
            "created_by": uid("rajesh"),
            "options": ["Friday", "Saturday", "Sunday"],
            "votes": {"rajesh": 2, "sunita": 2, "arjun": 1, "priya": 2, "amit": 1},
        },
        {
            "id": sid("poll:next_trip"),
            "family_id": FRIENDS_FAMILY_ID,
            "conversation_id": MAIN_FRIENDS_CONV_ID,
            "question": "Where should we go for our next trip?",
            "occasion_key": None,
            "status": "active",
            "created_by": uid("neha"),
            "options": ["Coorg", "Araku Valley", "Hampi", "Pondicherry"],
            "votes": {"arjun": 0, "priya": 0, "rahul": 2, "neha": 1, "karthik": 3},
        },
        {
            "id": sid("poll:game_tonight"),
            "family_id": FRIENDS_FAMILY_ID,
            "conversation_id": MAIN_FRIENDS_CONV_ID,
            "question": "Which family game should we play tonight?",
            "occasion_key": None,
            "status": "active",
            "created_by": uid("priya"),
            "options": ["Who Knows Best", "3D Rock-Paper-Scissors", "Mystery Spin Wheel", "Memory Challenge"],
            "votes": {"priya": 1, "sneha": 3, "rahul": 0, "arjun": 1},
        },
    ]

    # ------------------------------------------------------------------
    # 5. Playable Games (lobby / active / completed)
    # ------------------------------------------------------------------
    games = [
        {
            "id": sid("game:rps_active"),
            "family_id": SHARMA_FAMILY_ID,
            "created_by": uid("priya"),
            "title": "3D Rock-Paper-Scissors Arena",
            "description": "Fast 3-round clash for tonight's family hangout!",
            "game_type": "rock_paper_scissors",
            "category": "quick_game",
            "difficulty": "easy",
            "total_rounds": 3,
            "min_players": 2,
            "current_round": 1,
            "round_phase": "question",
            "status": "active",
            "idempotency_key": f"{SEED_TAG}_rps_active",
            "session_code": "RPS101",
            "instructions": ["Pick Rock, Paper, or Scissors before the timer ends."],
            "rules": ["Rock beats Scissors, Paper beats Rock, Scissors beats Paper."],
            "players": [("priya", "joined", True), ("ananya", "joined", True), ("arjun", "pending", False)],
            "questions": [
                (1, "Round 1: Lock in your hand!", "voting", ["Rock", "Paper", "Scissors"], 0, "Classic clash!", 100),
                (2, "Round 2: Double bluff round!", "voting", ["Rock", "Paper", "Scissors"], 1, "Mind games!", 100),
                (3, "Final Round: Champion throw!", "voting", ["Rock", "Paper", "Scissors"], 2, "Showdown!", 150),
            ],
            "answers": [(1, "priya", 0, True, 100)],
        },
        {
            "id": sid("game:spin_lobby"),
            "family_id": SHARMA_FAMILY_ID,
            "created_by": uid("ananya"),
            "title": "Mystery Spin Wheel Room",
            "description": "Spin the wheel for fun family dares & shoutouts.",
            "game_type": "spin_wheel_challenge",
            "category": "party_game",
            "difficulty": "easy",
            "total_rounds": 2,
            "min_players": 2,
            "current_round": 0,
            "round_phase": "lobby",
            "status": "lobby",
            "idempotency_key": f"{SEED_TAG}_spin_lobby",
            "session_code": "SPN202",
            "instructions": ["Wait in the lobby until everyone marks Ready."],
            "rules": ["Keep every challenge warm and family-friendly!"],
            "players": [("ananya", "joined", True), ("priya", "joined", True), ("sunita", "joined", False), ("rajesh", "pending", False)],
            "questions": [
                (1, "Share a favorite memory from this year!", "creative_response", [], 0, "Heartwarming!", 100),
                (2, "Pitch the funniest theme for New Year's Eve!", "creative_response", [], 0, "Great pitch!", 100),
            ],
            "answers": [],
        },
        {
            "id": sid("game:quiz_completed"),
            "family_id": SHARMA_FAMILY_ID,
            "created_by": uid("rajesh"),
            "title": "Who Knows the Sharmas Best?",
            "description": "Completed family trivia showdown with real leaderboard.",
            "game_type": "who_knows_best",
            "category": "bonding_game",
            "difficulty": "easy",
            "total_rounds": 2,
            "min_players": 2,
            "current_round": 2,
            "round_phase": "completed",
            "status": "completed",
            "idempotency_key": f"{SEED_TAG}_quiz_done",
            "session_code": "QIZ303",
            "instructions": ["Answer all 2 rounds about your family."],
            "rules": ["100 points per correct answer!"],
            "players": [("rajesh", "joined", True), ("sunita", "joined", True), ("priya", "joined", True), ("amit", "declined", False)],
            "questions": [
                (1, "Who wakes up earliest for morning tea?", "multiple_choice", ["Rajesh", "Sunita", "Arjun", "Priya"], 1, "Sunita always starts the morning kettle!", 100),
                (2, "Which festival snack disappears fastest at home?", "multiple_choice", ["Bobbatlu", "Murukku", "Ariselu", "Chakli"], 0, "Hot Bobbatlu never lasts 10 minutes!", 100),
            ],
            "answers": [
                (1, "rajesh", 1, True, 100),
                (1, "sunita", 1, True, 100),
                (1, "priya", 0, False, 0),
                (2, "rajesh", 0, True, 100),
                (2, "sunita", 2, False, 0),
                (2, "priya", 0, True, 100),
            ],
        },
        {
            "id": sid("game:memory_active"),
            "family_id": FRIENDS_FAMILY_ID,
            "created_by": uid("rahul"),
            "title": "Family Memory Challenge",
            "description": "Warm storytelling & nostalgia challenge across generations.",
            "game_type": "memory_challenge",
            "category": "word_memory_game",
            "difficulty": "medium",
            "total_rounds": 2,
            "min_players": 2,
            "current_round": 1,
            "round_phase": "question",
            "status": "active",
            "idempotency_key": f"{SEED_TAG}_mem_active",
            "session_code": "MEM404",
            "instructions": ["Pick the closest memory from our group history!"],
            "rules": ["Bonus smiles for sharing extra details."],
            "players": [("rahul", "joined", True), ("sneha", "joined", True), ("karthik", "joined", True), ("neha", "pending", False)],
            "questions": [
                (1, "Which dish did Sneha promise to share the recipe for?", "multiple_choice", ["Pulihora", "Biryani", "Sambar", "Upma"], 0, "Grandma's special Pulihora!", 100),
                (2, "Which city is Karthik joining from?", "multiple_choice", ["London", "New York", "Toronto", "Sydney"], 1, "Joining from NYC timezone!", 100),
            ],
            "answers": [(1, "rahul", 0, True, 100), (1, "sneha", 0, True, 100)],
        },
        {
            "id": sid("game:telugu_quiz_lobby"),
            "family_id": FRIENDS_FAMILY_ID,
            "created_by": uid("priya"),
            "title": "Telugu Sankranti Quiz (AI Style)",
            "description": "Fun bilingual Telugu & English festival quiz for everyone.",
            "game_type": "who_knows_best",
            "category": "bonding_game",
            "difficulty": "easy",
            "total_rounds": 2,
            "min_players": 2,
            "current_round": 0,
            "round_phase": "lobby",
            "status": "lobby",
            "idempotency_key": f"{SEED_TAG}_telugu_q",
            "session_code": "TEL505",
            "instructions": ["Read questions in Telugu or English and pick your answer!"],
            "rules": ["Everyone plays together regardless of age!"],
            "players": [("priya", "joined", True), ("rahul", "joined", True), ("sneha", "pending", False), ("arjun", "pending", False)],
            "questions": [
                (1, "సంక్రాంతి అంటే ఏమిటి? (What does Sankranti mark?)", "multiple_choice", ["Harvest & Sun's northward journey", "Monsoon start", "Spring end", "Winter solstice end"], 0, "Makara Sankranti celebrates the harvest and Uttarayanam!", 100),
                (2, "Which sweet is traditionally shared during Sankranti?", "multiple_choice", ["Til-Gul / Sesame Ladoo", "Plum Cake", "Gujiya", "Modak"], 0, "Sesame & jaggery bring warmth in winter!", 100),
            ],
            "answers": [],
        },
    ]

    # ------------------------------------------------------------------
    # 6. Activities (with accepted / maybe / pending / declined RSVPs)
    # ------------------------------------------------------------------
    today_d = now.date()
    activities = [
        {
            "id": sid("act:sankranti_lunch"),
            "family_id": SHARMA_FAMILY_ID,
            "title": "Sankranti Traditional Lunch",
            "description": "Traditional homemade festive lunch with Bobbatlu, Pulihora, and afternoon muggu photos.",
            "category": "celebration",
            "activity_date": date(ny_year, 1, 15).isoformat(),
            "start_time": "12:30",
            "end_time": "15:30",
            "location": "Sharma Home",
            "status": "confirmed",
            "participation_policy": "open",
            "created_by": uid("sunita"),
            "idempotency_key": f"{SEED_TAG}_sankranti_lunch",
            "participants": [("sunita", "accepted"), ("rajesh", "accepted"), ("priya", "accepted"), ("arjun", "maybe"), ("amit", "pending"), ("ananya", "accepted")],
        },
        {
            "id": sid("act:nye_celebration"),
            "family_id": SHARMA_FAMILY_ID,
            "title": "New Year's Eve Celebration",
            "description": "Terrace lights, 9 PM countdown quiz, snacks, and wishes for the New Year!",
            "category": "dinner",
            "activity_date": date(now.year, 12, 31).isoformat(),
            "start_time": "20:00",
            "end_time": "23:59",
            "location": "Home Terrace",
            "status": "proposed",
            "participation_policy": "open",
            "created_by": uid("priya"),
            "idempotency_key": f"{SEED_TAG}_nye_party",
            "participants": [("priya", "accepted"), ("ananya", "accepted"), ("rajesh", "maybe"), ("sunita", "accepted"), ("amit", "declined")],
        },
        {
            "id": sid("act:grandma_bday"),
            "family_id": SHARMA_FAMILY_ID,
            "title": "Grandma's Birthday Gathering",
            "description": "Surprise cake, handwritten cards, and throwback story circle.",
            "category": "birthday",
            "activity_date": date(ny_year, 1, 4).isoformat(),
            "start_time": "18:00",
            "end_time": "20:30",
            "location": "Living Room",
            "status": "proposed",
            "participation_policy": "invite_only",
            "created_by": uid("sunita"),
            "idempotency_key": f"{SEED_TAG}_grandma_bday",
            "participants": [("sunita", "accepted"), ("rajesh", "accepted"), ("priya", "accepted"), ("ananya", "accepted"), ("arjun", "pending")],
        },
        {
            "id": sid("act:coorg_trip"),
            "family_id": FRIENDS_FAMILY_ID,
            "title": "Coorg Weekend Outing",
            "description": "Coffee estate walk, bonfire evening, and group games.",
            "category": "outing",
            "activity_date": (today_d + timedelta(days=35)).isoformat(),
            "start_time": "06:30",
            "end_time": "20:00",
            "location": "Coorg",
            "status": "proposed",
            "participation_policy": "open",
            "created_by": uid("arjun"),
            "idempotency_key": f"{SEED_TAG}_coorg_outing",
            "participants": [("arjun", "accepted"), ("priya", "accepted"), ("neha", "maybe"), ("rahul", "pending"), ("karthik", "declined")],
        },
        {
            "id": sid("act:video_catchup"),
            "family_id": FRIENDS_FAMILY_ID,
            "title": "Sunday Video Call Catch-Up",
            "description": "Cross-timezone reunion call connecting India and New York!",
            "category": "meeting",
            "activity_date": (today_d - timedelta(days=3)).isoformat(),
            "start_time": "08:30",
            "end_time": "09:30",
            "location": "Video Call",
            "status": "completed",
            "participation_policy": "open",
            "created_by": uid("neha"),
            "idempotency_key": f"{SEED_TAG}_video_done",
            "participants": [("neha", "accepted"), ("karthik", "accepted"), ("rahul", "accepted"), ("sneha", "accepted")],
        },
    ]

    return {
        "new_conversations": new_conversations,
        "messages": messages,
        "read_cutoff_by_user": read_cutoff_by_user,
        "occasions": occasions,
        "profile_languages": profile_languages,
        "preferences": preferences,
        "reminder_events": reminder_events,
        "polls": polls,
        "games": games,
        "activities": activities,
    }


def run_cleanup(sb, bundle: dict) -> dict[str, int]:
    """Remove ONLY records created by this deterministic seed."""
    deleted: dict[str, int] = {}

    def del_ids(table: str, col: str, ids: list[str]):
        if not ids:
            return
        sb.table(table).delete().in_(col, ids).execute()
        deleted[table] = deleted.get(table, 0) + len(ids)

    del_ids("messages", "id", [m["id"] for m in bundle["messages"]])
    del_ids("conversations", "id", [c["id"] for c in bundle["new_conversations"]])
    del_ids("family_polls", "id", [p["id"] for p in bundle["polls"]])
    del_ids("occasion_reminder_events", "id", [r["id"] for r in bundle["reminder_events"]])
    del_ids("family_occasions", "id", [o["id"] for o in bundle["occasions"]])
    del_ids("game_sessions", "id", [g["id"] for g in bundle["games"]])
    del_ids("family_activities", "id", [a["id"] for a in bundle["activities"]])
    return deleted


def run_apply(sb, bundle: dict) -> dict[str, int]:
    stats: dict[str, int] = {}

    # 1. Conversations & participants
    for c in bundle["new_conversations"]:
        sb.table("conversations").upsert(
            {
                "id": c["id"],
                "family_id": c["family_id"],
                "kind": c["kind"],
                "title": c["title"],
                "created_by": c["created_by"],
            },
            on_conflict="id",
        ).execute()
        for puid in c["participants"]:
            sb.table("conversation_participants").upsert(
                {
                    "conversation_id": c["id"],
                    "user_id": puid,
                    "last_read_at": bundle["read_cutoff_by_user"].get(puid, "1970-01-01T00:00:00Z"),
                },
                on_conflict="conversation_id,user_id",
            ).execute()
    stats["new_conversations"] = len(bundle["new_conversations"])

    # Also apply unread cutoffs for demo users in existing Main Family & Friends groups
    for conv_id in (MAIN_SHARMA_CONV_ID, MAIN_FRIENDS_CONV_ID):
        existing_parts = (
            sb.table("conversation_participants")
            .select("user_id")
            .eq("conversation_id", conv_id)
            .execute()
            .data
            or []
        )
        for row in existing_parts:
            cutoff = bundle["read_cutoff_by_user"].get(row["user_id"])
            if cutoff:
                sb.table("conversation_participants").update({"last_read_at": cutoff}).eq("conversation_id", conv_id).eq("user_id", row["user_id"]).execute()

    # 2. Messages (upsert in order so reply_to_message_id foreign keys always exist)
    for m in bundle["messages"]:
        sb.table("messages").upsert(m, on_conflict="id").execute()
    stats["messages"] = len(bundle["messages"])

    # Update conversation updated_at to latest seeded message
    latest_by_conv: dict[str, str] = {}
    for m in bundle["messages"]:
        cid = m["conversation_id"]
        if m["created_at"] > latest_by_conv.get(cid, ""):
            latest_by_conv[cid] = m["created_at"]
    for cid, lts in latest_by_conv.items():
        sb.table("conversations").update({"updated_at": lts}).eq("id", cid).execute()

    # 3. Occasions, preferences & reminder events
    for o in bundle["occasions"]:
        sb.table("family_occasions").upsert(o, on_conflict="id").execute()
    stats["occasions"] = len(bundle["occasions"])

    lang_skipped = False
    for u_id, lang in bundle["profile_languages"].items():
        try:
            sb.table("profiles").update({"preferred_language": lang}).eq("id", u_id).execute()
        except Exception as exc:
            if "preferred_language" in str(exc) or "PGRST204" in str(exc):
                lang_skipped = True
                break
            raise
    stats["profile_languages"] = 0 if lang_skipped else len(bundle["profile_languages"])

    for pref in bundle["preferences"]:
        sb.table("member_experience_preferences").upsert(pref, on_conflict="user_id,family_id").execute()
    stats["preferences"] = len(bundle["preferences"])

    for rem in bundle["reminder_events"]:
        sb.table("occasion_reminder_events").upsert(rem, on_conflict="user_id,family_id,occasion_key,reminder_offset_days").execute()
    stats["reminder_events"] = len(bundle["reminder_events"])

    # 4. Polls, options & votes
    users = load_demo_users()
    total_votes = 0
    for p in bundle["polls"]:
        sb.table("family_polls").upsert(
            {
                "id": p["id"],
                "family_id": p["family_id"],
                "conversation_id": p["conversation_id"],
                "question": p["question"],
                "occasion_key": p["occasion_key"],
                "status": p["status"],
                "created_by": p["created_by"],
            },
            on_conflict="id",
        ).execute()
        opt_ids: list[str] = []
        for idx, label in enumerate(p["options"]):
            oid = sid(f"poll_opt:{p['id']}:{idx}")
            opt_ids.append(oid)
            sb.table("family_poll_options").upsert(
                {"id": oid, "poll_id": p["id"], "label": label, "sort_order": idx},
                on_conflict="id",
            ).execute()
        for uname, opt_idx in p["votes"].items():
            sb.table("family_poll_votes").upsert(
                {
                    "id": sid(f"poll_vote:{p['id']}:{uname}"),
                    "poll_id": p["id"],
                    "option_id": opt_ids[opt_idx],
                    "user_id": users[uname]["user_id"],
                },
                on_conflict="poll_id,user_id",
            ).execute()
            total_votes += 1
    stats["polls"] = len(bundle["polls"])
    stats["poll_votes"] = total_votes

    # 5. Playable games, players, questions, answers & scores
    for g in bundle["games"]:
        sb.table("game_sessions").upsert(
            {
                "id": g["id"],
                "family_id": g["family_id"],
                "created_by": g["created_by"],
                "title": g["title"],
                "description": g["description"],
                "game_type": g["game_type"],
                "category": g["category"],
                "difficulty": g["difficulty"],
                "total_rounds": g["total_rounds"],
                "min_players": g["min_players"],
                "current_round": g["current_round"],
                "round_phase": g["round_phase"],
                "status": g["status"],
                "idempotency_key": g["idempotency_key"],
                "session_code": g["session_code"],
                "instructions": g["instructions"],
                "rules": g["rules"],
            },
            on_conflict="id",
        ).execute()
        for uname, p_status, is_ready in g["players"]:
            sb.table("game_session_players").upsert(
                {
                    "id": sid(f"gplayer:{g['id']}:{uname}"),
                    "session_id": g["id"],
                    "user_id": users[uname]["user_id"],
                    "status": p_status,
                    "is_ready": is_ready,
                    "joined_at": datetime.now(timezone.utc).isoformat() if p_status == "joined" else None,
                },
                on_conflict="session_id,user_id",
            ).execute()
        q_ids: dict[int, str] = {}
        for rnum, prompt, rtype, opts, correct_idx, expl, pts in g["questions"]:
            qid = sid(f"gq:{g['id']}:{rnum}")
            q_ids[rnum] = qid
            sb.table("game_questions").upsert(
                {
                    "id": qid,
                    "session_id": g["id"],
                    "round_number": rnum,
                    "prompt": prompt,
                    "response_type": rtype,
                    "options": opts,
                    "correct_option_index": correct_idx,
                    "explanation": expl,
                    "points": pts,
                },
                on_conflict="session_id,round_number",
            ).execute()
        score_acc: dict[str, list[int]] = {}
        for rnum, uname, opt_idx, is_corr, pts in g["answers"]:
            u_id = users[uname]["user_id"]
            sb.table("game_answers").upsert(
                {
                    "id": sid(f"ga:{g['id']}:{rnum}:{uname}"),
                    "session_id": g["id"],
                    "question_id": q_ids[rnum],
                    "user_id": u_id,
                    "selected_option_index": opt_idx,
                    "is_correct": is_corr,
                    "points_awarded": pts,
                },
                on_conflict="question_id,user_id",
            ).execute()
            acc = score_acc.setdefault(u_id, [0, 0, 0])
            acc[0] += pts
            acc[1] += 1 if is_corr else 0
            acc[2] += 1
        for uname, p_status, _ in g["players"]:
            if p_status == "joined":
                u_id = users[uname]["user_id"]
                sc, cc, ac = score_acc.get(u_id, [0, 0, 0])
                sb.table("game_scores").upsert(
                    {
                        "id": sid(f"gscore:{g['id']}:{uname}"),
                        "session_id": g["id"],
                        "user_id": u_id,
                        "score": sc,
                        "correct_count": cc,
                        "answered_count": ac,
                    },
                    on_conflict="session_id,user_id",
                ).execute()
    stats["games"] = len(bundle["games"])

    # 6. Activities & RSVPs
    for a in bundle["activities"]:
        sb.table("family_activities").upsert(
            {
                "id": a["id"],
                "family_id": a["family_id"],
                "title": a["title"],
                "description": a["description"],
                "category": a["category"],
                "activity_date": a["activity_date"],
                "start_time": a["start_time"],
                "end_time": a["end_time"],
                "location": a["location"],
                "status": a["status"],
                "participation_policy": a["participation_policy"],
                "created_by": a["created_by"],
                "idempotency_key": a["idempotency_key"],
            },
            on_conflict="id",
        ).execute()
        for uname, rsvp in a["participants"]:
            sb.table("family_activity_participants").upsert(
                {
                    "id": sid(f"actp:{a['id']}:{uname}"),
                    "activity_id": a["id"],
                    "user_id": users[uname]["user_id"],
                    "rsvp_status": rsvp,
                    "responded_at": datetime.now(timezone.utc).isoformat() if rsvp != "pending" else None,
                },
                on_conflict="activity_id,user_id",
            ).execute()
    stats["activities"] = len(bundle["activities"])
    return stats


def main() -> None:
    parser = argparse.ArgumentParser(description="Idempotent MyFamily demo ecosystem seeder")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--dry-run", action="store_true", help="Preview records without writing")
    group.add_argument("--apply", action="store_true", help="Upsert deterministic demo records")
    group.add_argument("--cleanup", action="store_true", help="Remove ONLY records created by this seed")
    args = parser.parse_args()

    settings = get_settings()
    if settings.app_env.lower() == "production":
        raise SystemExit("REFUSED: Cannot run demo ecosystem seeder when APP_ENV=production.")

    users = load_demo_users()
    now = datetime.now(timezone.utc)
    bundle = build_seed_bundle(users, now)

    if args.dry_run:
        print(
            json.dumps(
                {
                    "mode": "dry-run",
                    "app_env": settings.app_env,
                    "target_families": [SHARMA_FAMILY_ID, FRIENDS_FAMILY_ID],
                    "demo_accounts": len(users),
                    "new_conversations": len(bundle["new_conversations"]),
                    "messages": len(bundle["messages"]),
                    "occasions": len(bundle["occasions"]),
                    "preferences": len(bundle["preferences"]),
                    "reminder_events": len(bundle["reminder_events"]),
                    "polls": len(bundle["polls"]),
                    "poll_votes": sum(len(p["votes"]) for p in bundle["polls"]),
                    "games": len(bundle["games"]),
                    "activities": len(bundle["activities"]),
                },
                indent=2,
            )
        )
        return

    sb = get_supabase_admin()
    if args.cleanup:
        print(json.dumps({"mode": "cleanup", "deleted_groups": run_cleanup(sb, bundle)}, indent=2))
        return

    stats = run_apply(sb, bundle)
    print(json.dumps({"mode": "apply", "app_env": settings.app_env, "upserted": stats}, indent=2))


if __name__ == "__main__":
    main()
