from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app
from app.services.game_rules import rock_paper_scissors_points
from app.supabase_client import get_supabase_admin
from tests.test_activities import ActivitiesFakeSupabase, _auth
from tests.test_auth_and_families import FakeQuery

client = TestClient(app)


class PollQuery(FakeQuery):
    def upsert(self, payload, on_conflict=None):
        self._op = "upsert"
        self._payload = payload
        return self

    def execute(self):
        if self._op == "upsert":
            rows = self._db[self._table]
            for row in rows:
                if row["poll_id"] == self._payload["poll_id"] and row["user_id"] == self._payload["user_id"]:
                    row.update(self._payload)
                    return SimpleNamespace(data=[dict(row)])
            self._op = "insert"
        return super().execute()


class PollSupabase(ActivitiesFakeSupabase):
    def __init__(self):
        super().__init__()
        self.db["activity_polls"] = []
        self.db["activity_poll_votes"] = []
        self.db["game_wheel_spins"] = []

    def table(self, name):
        return PollQuery(self.db, name)


def test_rps_scoring_all_moves_and_multiplayer():
    assert rock_paper_scissors_points(0, [2], 100) == 100
    assert rock_paper_scissors_points(1, [0], 100) == 100
    assert rock_paper_scissors_points(2, [1], 100) == 100
    assert rock_paper_scissors_points(0, [1], 100) == 0
    assert rock_paper_scissors_points(0, [0], 100) == 50
    assert rock_paper_scissors_points(0, [2, 1], 100) == 50
    assert rock_paper_scissors_points(0, [], 100) == 0


def test_shared_activity_poll_votes_and_family_isolation():
    fake = PollSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        activity = client.post("/api/v1/activities", headers=_auth(), json={
            "family_id": "fam-1", "title": "Dinner", "activity_date": "2027-01-10",
        }).json()
        base = f"/api/v1/activities/{activity['id']}/polls"
        payload = {"kind": "date", "question": "When?", "options": ["2027-01-10", "2027-01-11"]}
        assert client.post(base, headers=_auth(), json={**payload, "options": ["2027-01-10"] * 2}).status_code == 422
        poll = client.post(base, headers=_auth(), json=payload)
        assert poll.status_code == 201
        poll_id = poll.json()["id"]
        vote_url = f"{base}/{poll_id}/vote"
        assert client.put(vote_url, headers=_auth("token-outsider"), json={"option_index": 0}).status_code == 403
        assert client.put(vote_url, headers=_auth(), json={"option_index": 5}).status_code == 422
        assert client.put(vote_url, headers=_auth(), json={"option_index": 0}).json()[0]["counts"] == [1, 0]
        assert client.put(vote_url, headers=_auth("token-member"), json={"option_index": 1}).json()[0]["counts"] == [1, 1]
        assert client.put(vote_url, headers=_auth(), json={"option_index": 1}).json()[0]["counts"] == [0, 2]
        assert client.get(base, headers=_auth("token-member")).json()[0]["my_vote"] == 1
    finally:
        app.dependency_overrides.clear()

def test_multiplayer_wheel_and_rps_rounds():
    fake = PollSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        for game_type in ("spin_wheel_challenge", "rock_paper_scissors"):
            is_wheel = game_type == "spin_wheel_challenge"
            created = client.post("/api/v1/games", headers=_auth(), json={
                "family_id": "fam-1", "title": game_type, "game_type": game_type,
                "invited_user_ids": ["user-2"], "min_players": 2,
                "questions": [{"round_number": 1, "prompt": "Choose your move",
                               "response_type": "creative_response" if is_wheel else "voting",
                               "options": [] if is_wheel else ["Rock", "Paper", "Scissors"], "points": 100}],
            })
            assert created.status_code == 201, created.text
            sid = created.json()["id"]
            base = f"/api/v1/games/{sid}"
            assert client.post(f"{base}/respond", headers=_auth("token-member"),
                               json={"action": "join", "is_ready": True}).status_code == 200
            started = client.post(f"{base}/start", headers=_auth())
            assert started.status_code == 200, started.text
            qid = started.json()["current_question"]["id"]
            if is_wheel:
                answer = {"question_id": qid, "response_text": "A story"}
                assert client.post(f"{base}/answer", headers=_auth(), json=answer).status_code == 409
                assert client.post(f"{base}/spin", headers=_auth("token-member"),
                                   json={"question_id": qid}).status_code == 403
                with patch("app.routes.games.secrets.randbelow", return_value=4):
                    spun = client.post(f"{base}/spin", headers=_auth(), json={"question_id": qid})
                assert spun.status_code == 200, spun.text
                assert spun.json()["wheel_spin_index"] == 4
                assert client.get(base, headers=_auth("token-member")).json()["wheel_spin_index"] == 4
                assert client.post(f"{base}/answer", headers=_auth(), json=answer).status_code == 200
            else:
                for token, move in (("token-owner", 0), ("token-member", 2)):
                    assert client.post(f"{base}/answer", headers=_auth(token),
                                       json={"question_id": qid, "selected_option_index": move}).status_code == 200
                reveal = client.post(f"{base}/reveal", headers=_auth())
                assert reveal.status_code == 200, reveal.text
                scores = {s["user_id"]: s["score"] for s in reveal.json()["leaderboard"]}
                assert scores == {"user-1": 100, "user-2": 0}
                again = client.post(f"{base}/reveal", headers=_auth())
                assert {s["user_id"]: s["score"] for s in again.json()["leaderboard"]} == scores
    finally:
        app.dependency_overrides.clear()
