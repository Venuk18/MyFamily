from types import SimpleNamespace

from fastapi.testclient import TestClient

from app.main import app
from app.supabase_client import get_supabase_admin

client = TestClient(app)


class FakeQuery:
    def __init__(self, db: dict[str, list[dict]], table_name: str) -> None:
        self._db = db
        self._table = table_name
        self._op = "select"
        self._filters: list[tuple[str, str, object]] = []
        self._payload: dict | None = None
        self._limit: int | None = None

    def select(self, _cols: str) -> "FakeQuery":
        self._op = "select"
        return self

    def insert(self, payload: dict) -> "FakeQuery":
        self._op = "insert"
        self._payload = payload
        return self

    def update(self, payload: dict) -> "FakeQuery":
        self._op = "update"
        self._payload = payload
        return self

    def delete(self) -> "FakeQuery":
        self._op = "delete"
        return self

    def eq(self, col: str, val: object) -> "FakeQuery":
        self._filters.append(("eq", col, val))
        return self

    def in_(self, col: str, vals: list[object]) -> "FakeQuery":
        self._filters.append(("in", col, vals))
        return self

    def order(self, _col: str, desc: bool = False) -> "FakeQuery":
        return self

    def limit(self, count: int) -> "FakeQuery":
        self._limit = count
        return self

    def _matches(self, row: dict) -> bool:
        for kind, col, val in self._filters:
            if kind == "eq" and row.get(col) != val:
                return False
            if kind == "in" and row.get(col) not in val:  # type: ignore[operator]
                return False
        return True

    def execute(self) -> SimpleNamespace:
        rows = self._db[self._table]
        if self._op == "select":
            matched = [dict(r) for r in rows if self._matches(r)]
            if self._limit is not None:
                matched = matched[: self._limit]
            return SimpleNamespace(data=matched)

        if self._op == "insert":
            assert self._payload is not None
            new_row = dict(self._payload)
            if "id" not in new_row:
                new_row["id"] = f"{self._table}-{len(rows) + 1}"
            if "created_at" not in new_row:
                new_row["created_at"] = "2026-12-25T00:00:00+00:00"
            if self._table == "family_members" and "joined_at" not in new_row:
                new_row["joined_at"] = "2026-12-25T00:00:00+00:00"
            rows.append(new_row)
            return SimpleNamespace(data=[dict(new_row)])

        if self._op == "update":
            assert self._payload is not None
            updated: list[dict] = []
            for row in rows:
                if self._matches(row):
                    row.update(self._payload)
                    updated.append(dict(row))
            return SimpleNamespace(data=updated)

        if self._op == "delete":
            kept: list[dict] = []
            deleted: list[dict] = []
            for row in rows:
                if self._matches(row):
                    deleted.append(dict(row))
                else:
                    kept.append(row)
            self._db[self._table] = kept
            return SimpleNamespace(data=deleted)

        return SimpleNamespace(data=[])


class FakeAuth:
    def __init__(self, tokens: dict[str, dict]) -> None:
        self._tokens = tokens

    def get_user(self, token: str) -> SimpleNamespace:
        info = self._tokens.get(token)
        if not info:
            raise ValueError("Invalid token")
        return SimpleNamespace(
            user=SimpleNamespace(
                id=info["id"],
                email=info["email"],
                user_metadata={"full_name": info["full_name"]},
            )
        )


class FakeSupabase:
    def __init__(self) -> None:
        self.db: dict[str, list[dict]] = {
            "profiles": [],
            "families": [],
            "family_members": [],
            "family_invitations": [],
        }
        self.auth = FakeAuth(
            {
                "token-owner": {"id": "user-1", "email": "owner@example.com", "full_name": "Venu"},
                "token-member": {"id": "user-2", "email": "member@example.com", "full_name": "Ananya"},
                "token-outsider": {"id": "user-3", "email": "outsider@example.com", "full_name": "Stranger"},
            }
        )

    def table(self, name: str) -> FakeQuery:
        return FakeQuery(self.db, name)


def _auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_protected_routes_require_authentication() -> None:
    fake = FakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        assert client.get("/api/profiles/me").status_code == 401
        assert client.get("/api/families").status_code == 401
        assert client.post("/api/families", json={"name": "Test"}).status_code == 401
        assert client.post("/api/invitations/accept", json={"token": "x" * 16}).status_code == 401
    finally:
        app.dependency_overrides.clear()


def test_family_creation_invitation_join_and_authorization() -> None:
    fake = FakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # 1. Owner creates a family
        create_res = client.post(
            "/api/families",
            json={"name": "The Sharmas"},
            headers=_auth_header("token-owner"),
        )
        assert create_res.status_code == 201
        family = create_res.json()
        family_id = family["id"]
        assert family["role"] == "owner"
        assert family["created_by"] == "user-1"

        # 2. Outsider cannot view members of this family
        outsider_res = client.get(
            f"/api/families/{family_id}/members",
            headers=_auth_header("token-outsider"),
        )
        assert outsider_res.status_code == 403

        # 3. Owner generates a targeted invitation for member@example.com
        invite_res = client.post(
            f"/api/families/{family_id}/invitations",
            json={"email": "member@example.com", "role": "member", "expires_in_days": 7},
            headers=_auth_header("token-owner"),
        )
        assert invite_res.status_code == 201
        raw_token = invite_res.json()["invite_token"]
        # Raw token must not be stored in plaintext in the DB
        assert fake.db["family_invitations"][0]["token_hash"] != raw_token

        # 4. Verify invitation endpoint returns family preview
        verify_res = client.get(f"/api/invitations/verify?token={raw_token}")
        assert verify_res.status_code == 200
        assert verify_res.json()["family_name"] == "The Sharmas"

        # 5. Outsider with different email cannot accept targeted invitation
        wrong_user_accept = client.post(
            "/api/invitations/accept",
            json={"token": raw_token},
            headers=_auth_header("token-outsider"),
        )
        assert wrong_user_accept.status_code == 403

        # 6. Invited member accepts invitation
        accept_res = client.post(
            "/api/invitations/accept",
            json={"token": raw_token},
            headers=_auth_header("token-member"),
        )
        assert accept_res.status_code == 200
        assert accept_res.json()["role"] == "member"

        # 7. Regular member cannot create invitations or remove owner
        member_invite = client.post(
            f"/api/families/{family_id}/invitations",
            json={"role": "member"},
            headers=_auth_header("token-member"),
        )
        assert member_invite.status_code == 403

        remove_owner = client.delete(
            f"/api/families/{family_id}/members/user-1",
            headers=_auth_header("token-member"),
        )
        assert remove_owner.status_code == 400

        # 8. Owner promotes member to admin, then removes them
        promote_res = client.patch(
            f"/api/families/{family_id}/members/user-2",
            json={"role": "admin"},
            headers=_auth_header("token-owner"),
        )
        assert promote_res.status_code == 200
        assert promote_res.json()["role"] == "admin"

        remove_res = client.delete(
            f"/api/families/{family_id}/members/user-2",
            headers=_auth_header("token-owner"),
        )
        assert remove_res.status_code == 204
    finally:
        app.dependency_overrides.clear()


def test_username_uniqueness_and_family_settings() -> None:
    fake = FakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # Check username availability before assignment
        avail = client.get("/api/profiles/check-username?username=arjun_sharma")
        assert avail.status_code == 200
        assert avail.json() == {"username": "arjun_sharma", "available": True}

        # Owner sets username
        upd = client.patch(
            "/api/profiles/me",
            json={"full_name": "Venu Kumar", "username": "arjun_sharma"},
            headers=_auth_header("token-owner"),
        )
        assert upd.status_code == 200
        assert upd.json()["username"] == "arjun_sharma"

        # Another user cannot claim the same username
        conflict = client.patch(
            "/api/profiles/me",
            json={"full_name": "Ananya", "username": "arjun_sharma"},
            headers=_auth_header("token-member"),
        )
        assert conflict.status_code == 409

        # Owner creates family with description and updates settings
        fam = client.post(
            "/api/families",
            json={"name": "The Kumars", "description": "Our family home"},
            headers=_auth_header("token-owner"),
        )
        assert fam.status_code == 201
        family_id = fam.json()["id"]
        assert fam.json()["description"] == "Our family home"

        # Non-member cannot update family settings
        forbidden = client.patch(
            f"/api/families/{family_id}",
            json={"name": "Hacked"},
            headers=_auth_header("token-outsider"),
        )
        assert forbidden.status_code == 403

        # Owner updates family settings
        updated_fam = client.patch(
            f"/api/families/{family_id}",
            json={"name": "Kumar Family", "description": "Updated description"},
            headers=_auth_header("token-owner"),
        )
        assert updated_fam.status_code == 200
        assert updated_fam.json()["name"] == "Kumar Family"
        assert updated_fam.json()["description"] == "Updated description"
    finally:
        app.dependency_overrides.clear()


def test_create_family_and_friends_groups_and_schema_error_handling() -> None:
    from postgrest.exceptions import APIError

    fake = FakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        fam_res = client.post(
            "/api/families",
            json={"name": "The Sharmas", "kind": "family"},
            headers=_auth_header("token-owner"),
        )
        assert fam_res.status_code == 201
        assert fam_res.json()["kind"] == "family"

        friends_res = client.post(
            "/api/families",
            json={"name": "The College Friends", "kind": "friends"},
            headers=_auth_header("token-owner"),
        )
        assert friends_res.status_code == 201
        assert friends_res.json()["kind"] == "friends"

        listed = client.get("/api/families", headers=_auth_header("token-owner"))
        assert listed.status_code == 200
        assert {item["kind"] for item in listed.json()} == {"family", "friends"}

        # Verify missing families.kind returns 503 with clear migration guidance
        class BrokenFamiliesQuery(FakeQuery):
            def execute(self) -> SimpleNamespace:
                if self._table == "families":
                    raise APIError({"message": "column families.kind does not exist", "code": "42703"})
                return super().execute()

        class BrokenFamiliesSupabase(FakeSupabase):
            def table(self, name: str) -> BrokenFamiliesQuery:
                return BrokenFamiliesQuery(self.db, name)

        app.dependency_overrides[get_supabase_admin] = lambda: BrokenFamiliesSupabase()
        err_res = client.post(
            "/api/families",
            json={"name": "Test", "kind": "family"},
            headers=_auth_header("token-owner"),
        )
        assert err_res.status_code == 503
        assert "004_groups_and_messaging.sql" in err_res.json()["detail"]
    finally:
        app.dependency_overrides.clear()
