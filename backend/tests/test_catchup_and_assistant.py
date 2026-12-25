import json
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.main import app
from app.services.sarvam import SarvamAPIError, SarvamTimeoutError

client = TestClient(app)

SAMPLE_MESSAGES = [
    {
        "id": "mf-4",
        "sender_id": "priya",
        "sender_name": "Priya Sharma",
        "sender_relation": "Daughter",
        "timestamp": "2 days ago · 1:45 PM",
        "text": "Amit Uncle suggested moving the date from Saturday Jan 3 to Sunday Jan 4.",
    },
    {
        "id": "mf-5",
        "sender_id": "rajesh",
        "sender_name": "Rajesh Sharma",
        "sender_relation": "Father",
        "timestamp": "2 days ago · 6:30 PM",
        "text": "Decision locked: Sunday, January 4 at 1:00 PM at our home.",
    },
    {
        "id": "mf-7",
        "sender_id": "sunita",
        "sender_name": "Sunita Sharma",
        "sender_relation": "Mother",
        "timestamp": "Yesterday · 5:40 PM",
        "text": "@Arjun, can you pick up Dadi's framed portrait on Friday?",
    },
]


def test_catchup_summary_success_and_source_filtering() -> None:
    sarvam_payload = json.dumps(
        {
            "headline": "Dadi's Birthday Lunch Moved to Sunday Jan 4",
            "summary": "The family agreed to host Dadi's birthday lunch on Sunday, January 4 at 1:00 PM.",
            "topics": [
                {
                    "topic": "Gathering Date",
                    "timeframe": "2 days ago",
                    "summary": "Moved from Jan 3 to Jan 4 so everyone can attend.",
                    "source_message_ids": ["mf-4", "mf-5", "hallucinated-id"],
                }
            ],
            "decisions": [
                {
                    "text": "Sunday, January 4 at 1:00 PM at home.",
                    "source_message_ids": ["mf-5"],
                }
            ],
            "upcoming_events": [
                {
                    "text": "Dadi's birthday lunch on Jan 4 at 1:00 PM.",
                    "source_message_ids": ["mf-5"],
                }
            ],
            "announcements": [],
            "tasks_for_user": [
                {
                    "text": "Pick up Dadi's framed portrait on Friday.",
                    "source_message_ids": ["mf-7"],
                }
            ],
            "questions_for_user": [],
        }
    )

    with patch(
        "app.services.catchup.call_sarvam_chat",
        new=AsyncMock(return_value=(sarvam_payload, "sarvam-105b-conversations")),
    ):
        response = client.post(
            "/api/v1/catchup/summary",
            json={
                "conversation_id": "main-family",
                "conversation_title": "Main Family Group",
                "mode": "important",
                "user_name": "Arjun Sharma",
                "days_away": 3,
                "simulated_unread_count": 250,
                "messages": SAMPLE_MESSAGES,
            },
        )

    assert response.status_code == 200
    body = response.json()
    assert body["analyzed_message_count"] == 3
    assert body["simulated_unread_count"] == 250
    assert body["model_used"] == "sarvam-105b-conversations"
    # Hallucinated message IDs must be stripped out
    assert body["topics"][0]["source_message_ids"] == ["mf-4", "mf-5"]
    assert body["decisions"][0]["source_message_ids"] == ["mf-5"]
    assert body["tasks_for_user"][0]["source_message_ids"] == ["mf-7"]


def test_catchup_summary_empty_conversation_returns_400() -> None:
    response = client.post(
        "/api/v1/catchup/summary",
        json={
            "conversation_id": "main-family",
            "conversation_title": "Main Family Group",
            "mode": "quick",
            "messages": [],
        },
    )
    assert response.status_code == 400
    assert "no messages" in response.json()["detail"].lower()


def test_catchup_summary_invalid_message_structure_returns_422() -> None:
    response = client.post(
        "/api/v1/catchup/summary",
        json={
            "conversation_id": "main-family",
            "conversation_title": "Main Family Group",
            "messages": [{"id": "", "text": "missing required fields"}],
        },
    )
    assert response.status_code == 422


def test_catchup_summary_sarvam_api_failure_returns_502() -> None:
    with patch(
        "app.services.catchup.call_sarvam_chat",
        new=AsyncMock(side_effect=SarvamAPIError("Sarvam AI returned 500: Upstream error")),
    ):
        response = client.post(
            "/api/v1/catchup/summary",
            json={
                "conversation_id": "main-family",
                "conversation_title": "Main Family Group",
                "messages": SAMPLE_MESSAGES,
            },
        )
    assert response.status_code == 502
    assert "Sarvam AI" in response.json()["detail"]


def test_catchup_summary_sarvam_timeout_returns_504() -> None:
    with patch(
        "app.services.catchup.call_sarvam_chat",
        new=AsyncMock(side_effect=SarvamTimeoutError("Sarvam AI timed out")),
    ):
        response = client.post(
            "/api/v1/catchup/summary",
            json={
                "conversation_id": "main-family",
                "conversation_title": "Main Family Group",
                "messages": SAMPLE_MESSAGES,
            },
        )
    assert response.status_code == 504
    assert "timed out" in response.json()["detail"].lower()


def test_catchup_ask_followup_returns_grounded_sources() -> None:
    sarvam_payload = json.dumps(
        {
            "answer": "Amit Uncle suggested moving the gathering from Jan 3 to Jan 4, and Dad locked Sunday Jan 4 at 1:00 PM.",
            "found_in_messages": True,
            "source_message_ids": ["mf-4", "mf-5"],
        }
    )

    with patch(
        "app.services.catchup.call_sarvam_chat",
        new=AsyncMock(return_value=(sarvam_payload, "sarvam-105b-conversations")),
    ):
        response = client.post(
            "/api/v1/catchup/ask",
            json={
                "conversation_id": "main-family",
                "conversation_title": "Main Family Group",
                "question": "Who suggested changing the date?",
                "messages": SAMPLE_MESSAGES,
            },
        )

    assert response.status_code == 200
    body = response.json()
    assert body["found_in_messages"] is True
    assert body["source_message_ids"] == ["mf-4", "mf-5"]


def test_assistant_chat_endpoint() -> None:
    sarvam_payload = json.dumps(
        {
            "reply": "Here is a warm reminder for Sunday's 1:00 PM lunch at home.",
            "source_message_ids": ["mf-5"],
        }
    )

    with patch(
        "app.services.catchup.call_sarvam_chat",
        new=AsyncMock(return_value=(sarvam_payload, "sarvam-105b-conversations")),
    ):
        response = client.post(
            "/api/v1/assistant/chat",
            json={
                "question": "Draft a short reminder for Sunday lunch.",
                "messages": SAMPLE_MESSAGES,
            },
        )

    assert response.status_code == 200
    body = response.json()
    assert "Sunday" in body["reply"]
    assert body["source_message_ids"] == ["mf-5"]
