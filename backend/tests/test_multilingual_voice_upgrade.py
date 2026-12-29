from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.auth import AuthenticatedUser, get_current_user
from app.main import app
from app.routes.conversations import clear_catchup_cache
from app.routes.voice import reset_tts_cache, reset_voice_rate_limit
from app.supabase_client import get_supabase_admin
from tests.test_auth_and_families import FakeSupabase


def test_language_capabilities_matrix_is_honest_including_urdu():
    client = TestClient(app)
    res = client.get("/api/voice/languages")
    assert res.status_code == 200
    langs = {item["code"]: item for item in res.json()["languages"]}

    # All 11 core languages verified live on BOTH Translation & TTS (`od-IN` NOT `or-IN`)
    for code in ("en-IN", "te-IN", "hi-IN", "ta-IN", "kn-IN", "ml-IN", "bn-IN", "mr-IN", "gu-IN", "pa-IN", "od-IN"):
        assert code in langs
        assert langs[code]["translation_supported"] is True
        assert langs[code]["tts_supported"] is True
        assert langs[code]["stt_supported"] is True
        assert langs[code]["ai_companion_supported"] is True
        assert langs[code]["catchup_supported"] is True

    # Honest reporting verified live: sarvam-translate:v1 supports Urdu/Assamese text,
    # while bulbul:v4-flash TTS does NOT support them yet.
    assert "ur-IN" in langs
    assert langs["ur-IN"]["translation_supported"] is True
    assert langs["ur-IN"]["tts_supported"] is False
    assert langs["ur-IN"]["note"]
    assert "as-IN" in langs
    assert langs["as-IN"]["translation_supported"] is True
    assert langs["as-IN"]["tts_supported"] is False
    assert langs["as-IN"]["note"]


def test_synthesize_translates_first_and_never_speaks_english_for_telugu():
    import base64

    reset_voice_rate_limit()
    reset_tts_cache()
    fake = FakeSupabase()
    fake.db["conversations"] = [{"id": "c1", "title": "Family", "kind": "group", "created_by": "u1"}]
    fake.db["conversation_participants"] = [{"conversation_id": "c1", "user_id": "u1"}]
    fake.db["messages"] = [
        {"id": "m1", "conversation_id": "c1", "sender_id": "u2", "content": "Family dinner is tomorrow at 7 PM."}
    ]

    telugu_text = "కుటుంబ భోజనం రేపు సాయంత్రం 7 గంటలకు ఉంది."
    fake_wav = b"RIFF1234WAVEfmt "
    tr_mock = AsyncMock(return_value=(telugu_text, "en-IN"))
    tts_mock = AsyncMock(return_value=fake_wav)

    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(id="u1", email="u1@x.com", full_name="Grandma")
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        client = TestClient(app)
        with patch("app.routes.voice.call_sarvam_translate", new=tr_mock), patch(
            "app.routes.voice.call_sarvam_tts", new=tts_mock
        ):
            r = client.post(
                "/api/voice/synthesize",
                json={"message_id": "m1", "target_language": "te-IN"},
            )
            assert r.status_code == 200
            assert r.headers["x-audio-mode"] == "translated"
            assert r.headers["x-synthesized-language"] == "te-IN"
            b64 = r.headers["x-translated-text-b64"]
            padded = b64 + "=" * (-len(b64) % 4)
            assert base64.urlsafe_b64decode(padded).decode("utf-8") == telugu_text
            # Crucial: TTS received TRANSLATED Telugu text + te-IN, NOT original English!
            tts_mock.assert_awaited_once_with(telugu_text, "te-IN")
            assert tr_mock.call_count == 1
    finally:
        app.dependency_overrides.clear()
        reset_tts_cache()
        reset_voice_rate_limit()


def test_translate_skips_same_language_and_blocks_unauthorized_user():
    from app.routes.voice import reset_translation_cache

    reset_voice_rate_limit()
    reset_translation_cache()
    fake = FakeSupabase()
    fake.db["conversations"] = [{"id": "c1", "title": "Family", "kind": "group", "created_by": "u1"}]
    fake.db["conversation_participants"] = [{"conversation_id": "c1", "user_id": "u1"}]
    fake.db["messages"] = [
        {"id": "m_te", "conversation_id": "c1", "sender_id": "u1", "content": "నువ్వు ఎప్పుడు ఇంటికి వస్తావు?"}
    ]
    tr_mock = AsyncMock(return_value=("should-not-run", "te-IN"))

    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        client = TestClient(app)
        app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(id="u1", email="u1@x.com", full_name="Grandma")
        with patch("app.routes.voice.call_sarvam_translate", new=tr_mock):
            r_same = client.post("/api/voice/translate", json={"message_id": "m_te", "target_language": "te-IN"})
            assert r_same.status_code == 200
            assert r_same.json()["skipped_same_language"] is True
            assert tr_mock.call_count == 0

        # Non-member u_other must receive 403 Forbidden
        app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(id="u_other", email="o@x.com", full_name="Stranger")
        r_forbid = client.post("/api/voice/translate", json={"message_id": "m_te", "target_language": "en-IN"})
        assert r_forbid.status_code == 403
        r_tts_forbid = client.post("/api/voice/synthesize", json={"message_id": "m_te", "target_language": "en-IN"})
        assert r_tts_forbid.status_code == 403
    finally:
        app.dependency_overrides.clear()
        reset_translation_cache()
        reset_voice_rate_limit()


def test_odia_normalization_and_url_masking():
    from app.services.sarvam import _mask_urls, _unmask_urls, normalize_language_code

    assert normalize_language_code("or-IN") == "od-IN"
    assert normalize_language_code("od-IN") == "od-IN"

    masked, mp = _mask_urls("Join dinner https://myfamily.app/join?x=1 😊")
    assert "https://myfamily.app/join?x=1" not in masked
    assert _unmask_urls(masked, mp) == "Join dinner https://myfamily.app/join?x=1 😊"


def test_register_validates_and_saves_preferred_language():
    fake = FakeSupabase()
    fake.db["profiles"] = []

    class FakeAdmin:
        def create_user(self, payload):
            self.last = payload
            class U:
                id = "new-u1"
            class R:
                user = U()
            return R()

    fake_admin = FakeAdmin()
    fake.auth = type("FakeAuth", (), {"admin": fake_admin})()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        client = TestClient(app)
        r_bad = client.post(
            "/api/auth/register-username",
            json={"username": "grandma_te", "full_name": "Meera", "password": "StrongPassword1!", "preferred_language": "xx-ZZ"},
        )
        assert r_bad.status_code == 422

        r_ok = client.post(
            "/api/auth/register-username",
            json={"username": "grandma_te", "full_name": "Meera", "password": "StrongPassword1!", "preferred_language": "te-IN"},
        )
        assert r_ok.status_code == 201
        assert r_ok.json()["preferred_language"] == "te-IN"
        assert fake_admin.last["user_metadata"]["preferred_language"] == "te-IN"
    finally:
        app.dependency_overrides.clear()


def test_synthesize_text_caches_and_rejects_unsupported_language():
    reset_voice_rate_limit()
    reset_tts_cache()
    fake_wav = b"RIFF1234WAVEfmt "
    tts_mock = AsyncMock(return_value=fake_wav)

    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(id="u1", email="u1@x.com", full_name="Arjun")
    try:
        client = TestClient(app)
        with patch("app.routes.voice.call_sarvam_tts", new=tts_mock):
            r1 = client.post(
                "/api/voice/synthesize-text",
                json={"text": "రేపు సాయంత్రం 7 గంటలకు కుటుంబ భోజనం ఉంది.", "language_code": "te-IN", "context_key": "cu"},
            )
            assert r1.status_code == 200
            assert r1.headers["x-tts-cache"] == "MISS"
            assert r1.content == fake_wav

            r2 = client.post(
                "/api/voice/synthesize-text",
                json={"text": "రేపు సాయంత్రం 7 గంటలకు కుటుంబ భోజనం ఉంది.", "language_code": "te-IN", "context_key": "cu"},
            )
            assert r2.status_code == 200
            assert r2.headers["x-tts-cache"] == "HIT"
            assert tts_mock.call_count == 1

            r_ur = client.post(
                "/api/voice/synthesize-text",
                json={"text": "Salam", "language_code": "ur-IN"},
            )
            assert r_ur.status_code == 422

        fb = client.post(
            "/api/voice/translate-feedback",
            json={"message_id": "m1", "target_language": "te-IN", "reason": "tone"},
        )
        assert fb.status_code == 200
        assert fb.json()["status"] == "received"
    finally:
        app.dependency_overrides.clear()
        reset_tts_cache()
        reset_voice_rate_limit()


def test_multilingual_catchup_cache_separates_languages():
    clear_catchup_cache()
    fake = FakeSupabase()
    now = datetime.now(timezone.utc)
    fake.db["profiles"] = [{"id": "u1", "full_name": "Arjun"}, {"id": "u2", "full_name": "Sunita"}]
    fake.db["conversations"] = [{"id": "c1", "title": "Family", "kind": "group", "created_by": "u1"}]
    fake.db["conversation_participants"] = [
        {"conversation_id": "c1", "user_id": "u1", "last_read_at": (now - timedelta(days=1)).isoformat()},
    ]
    fake.db["messages"] = [
        {"id": "m1", "conversation_id": "c1", "sender_id": "u2", "content": "Tomorrow family dinner at 7 PM.", "created_at": now.isoformat()}
    ]

    ai_mock = AsyncMock(
        return_value=(
            {
                "headline": "Dinner update",
                "summary": "Dinner at 7 PM.",
                "key_highlights": [],
                "structured_decisions": [],
                "action_items": [],
                "upcoming_plans": [],
                "family_moments": [],
            },
            "sarvam-test",
        )
    )

    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(id="u1", email="u1@x.com", full_name="Arjun")
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        client = TestClient(app)
        with patch("app.services.catchup.call_sarvam_json_with_retry", new=ai_mock):
            r_en = client.post(
                "/api/v1/conversations/c1/catchup/summary",
                json={"mode": "quick", "period": "last_7_days", "output_language": "en-IN"},
            )
            assert r_en.status_code == 200
            assert r_en.json()["cached"] is False

            r_te = client.post(
                "/api/v1/conversations/c1/catchup/summary",
                json={"mode": "quick", "period": "last_7_days", "output_language": "te-IN"},
            )
            assert r_te.status_code == 200
            assert r_te.json()["cached"] is False
            assert ai_mock.call_count == 2
            # Confirm Telugu language instruction was sent in prompt
            te_prompt = ai_mock.call_args_list[1].args[0][1]["content"]
            assert "Telugu" in te_prompt
    finally:
        app.dependency_overrides.clear()
        clear_catchup_cache()
