from rest_framework.test import APIClient
import re

import pytest
from django.core import mail

from apps.accounts.models import User

from .conftest import client_for, make_user

pytestmark = pytest.mark.django_db


def _code():
    return re.search(r"code is (\d{6})", mail.outbox[-1].body).group(1)


def _verified_email(anon, email):
    assert anon.post("/api/auth/otp/send", {"channel": "email", "target": email}, format="json").status_code == 204
    r = anon.post("/api/auth/otp/verify", {"channel": "email", "target": email, "code": _code()}, format="json")
    assert r.status_code == 200
    return r.json()["token"]


def _register(anon, **over):
    body = {
        "fullName": "New Person", "username": "newbie", "email": "new@example.com",
        "emailToken": _verified_email(anon, "new@example.com"),
        "password": "Corr3ct-horse-battery", "role": "user",
    }  # fmt: skip
    body.update(over)
    return anon.post("/api/auth/register", body, format="json")


def test_register_approve_login_flow(anon, admin_client):
    assert _register(anon).status_code == 201

    r = anon.post("/api/auth/login", {"username": "newbie", "password": "Corr3ct-horse-battery"}, format="json")
    assert r.status_code == 403 and r.json()["code"] == "pending_approval"

    pending = admin_client.get("/api/admin-portal/users?status=pending").json()
    assert [u["username"] for u in pending] == ["newbie"]
    assert "password" not in pending[0]
    assert admin_client.post(f"/api/admin-portal/users/{pending[0]['id']}/approve").status_code == 200

    r = anon.post("/api/auth/login", {"username": "newbie", "password": "Corr3ct-horse-battery"}, format="json")
    assert r.status_code == 200
    token = r.json()["token"]
    anon.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
    me = anon.get("/api/auth/me").json()
    assert me["username"] == "newbie" and me["role"] == "user" and me["status"] == "active"

    assert anon.post("/api/auth/logout").status_code == 204
    assert anon.get("/api/auth/me").status_code == 401


def test_admin_role_at_signup_is_only_a_request(anon):
    assert _register(anon, role="admin").status_code == 201
    user = User.objects.get(username="newbie")
    assert user.role == "user" and user.requested_role == "admin" and user.status == "pending"


def test_register_needs_matching_email_proof(anon):
    r = _register(anon, emailToken="not-a-real-token")
    assert r.status_code == 400 and r.json()["code"] == "otp_required"
    token = _verified_email(anon, "someone@example.com")
    r = _register(anon, emailToken=token)
    assert r.status_code == 400


def test_proof_is_single_use(anon):
    token = _verified_email(anon, "new@example.com")
    assert _register(anon, emailToken=token).status_code == 201
    r = _register(anon, emailToken=token, username="second", email="new@example.com")
    assert r.status_code in (400, 409)


def test_taken_username_conflicts_without_burning_the_code(anon):
    make_user("newbie")
    token = _verified_email(anon, "new@example.com")
    r = _register(anon, emailToken=token)
    assert r.status_code == 409 and r.json()["code"] == "username_taken"
    assert _register(anon, emailToken=token, username="other-name").status_code == 201


def test_weak_password_is_rejected_with_a_plain_message(anon):
    r = _register(anon, password="12345678")
    assert r.status_code == 422
    assert r.json()["code"] == "validation" and "Password" in r.json()["message"]


def test_otp_locks_after_five_wrong_tries(anon):
    anon.post("/api/auth/otp/send", {"channel": "email", "target": "a@example.com"}, format="json")
    real = _code()
    wrong = "000000" if real != "000000" else "111111"
    statuses = [
        anon.post("/api/auth/otp/verify", {"channel": "email", "target": "a@example.com", "code": wrong}, format="json").status_code
        for _ in range(5)
    ]
    assert statuses == [400, 400, 400, 400, 429]
    r = anon.post("/api/auth/otp/verify", {"channel": "email", "target": "a@example.com", "code": real}, format="json")
    assert r.status_code == 429


def test_otp_send_is_rate_limited_per_target(anon):
    codes = [anon.post("/api/auth/otp/send", {"channel": "email", "target": "a@example.com"}, format="json").status_code for _ in range(4)]
    assert codes == [204, 204, 204, 429]


def test_login_wrong_password_and_lockout(anon, operator):
    for _ in range(10):
        r = anon.post("/api/auth/login", {"username": "asha", "password": "nope"}, format="json")
        assert r.status_code == 401
    r = anon.post("/api/auth/login", {"username": "asha", "password": "S3cure-pass-42"}, format="json")
    assert r.status_code == 429


def test_guessing_from_one_address_does_not_lock_the_owner_out_elsewhere(anon, operator):
    for _ in range(10):
        r = anon.post("/api/auth/login", {"username": "asha", "password": "nope"}, format="json", REMOTE_ADDR="203.0.113.9")
        assert r.status_code == 401
    locked = anon.post("/api/auth/login", {"username": "asha", "password": "S3cure-pass-42"}, format="json", REMOTE_ADDR="203.0.113.9")
    assert locked.status_code == 429
    ok = anon.post("/api/auth/login", {"username": "asha", "password": "S3cure-pass-42"}, format="json", REMOTE_ADDR="198.51.100.7")
    assert ok.status_code == 200


def test_change_password_signs_out_other_sessions(operator):
    a, b = client_for(operator), client_for(operator)
    r = a.post("/api/auth/change-password", {"currentPassword": "wrong", "newPassword": "An0ther-good-pass"}, format="json")
    assert r.status_code == 400 and r.json()["code"] == "wrong_password"
    r = a.post("/api/auth/change-password", {"currentPassword": "S3cure-pass-42", "newPassword": "An0ther-good-pass"}, format="json")
    assert r.status_code == 204
    assert a.get("/api/auth/me").status_code == 200
    assert b.get("/api/auth/me").status_code == 401


def test_admin_endpoints_reject_regular_users_and_anonymous(user_client, anon, operator):
    assert user_client.get("/api/admin-portal/users").status_code == 403
    assert user_client.post(f"/api/admin-portal/users/{operator.pk}/approve").status_code == 403
    assert user_client.get("/api/admin-portal/dashboard").status_code == 403
    r = anon.get("/api/admin-portal/users")
    assert r.status_code == 401 and r.json()["code"] == "unauthenticated"


def test_rejected_user_cannot_sign_in_and_sees_the_reason(anon, admin_client):
    assert _register(anon).status_code == 201
    uid = admin_client.get("/api/admin-portal/users?status=pending").json()[0]["id"]
    assert admin_client.post(f"/api/admin-portal/users/{uid}/reject", {"reason": "Not a customer"}, format="json").status_code == 200
    r = anon.post("/api/auth/login", {"username": "newbie", "password": "Corr3ct-horse-battery"}, format="json")
    assert r.status_code == 403 and r.json()["code"] == "rejected" and "Not a customer" in r.json()["message"]
    assert User.objects.get(username="newbie").status == "rejected"


def test_profile_edit_only_changes_the_name(operator, user_client):
    r = user_client.patch("/api/auth/me", {"fullName": "Asha K", "role": "admin", "email": "x@y.z"}, format="json")
    assert r.status_code == 200 and r.json()["fullName"] == "Asha K"
    operator.refresh_from_db()
    assert operator.role == "user" and operator.email == "asha@example.com"


def test_pending_user_token_is_rejected(db):
    user = make_user("waiting", status="pending")
    assert client_for(user).get("/api/auth/me").status_code == 401


def test_owner_can_delete_own_account_with_password(owner_client, operator, anon):
    from apps.alerts.models import Threshold

    Threshold.objects.create(owner=operator, param="motorOverload", machine=None, limit=95)
    wrong = owner_client.post("/api/auth/delete-account", {"password": "nope"}, format="json")
    assert wrong.status_code == 400 and User.objects.filter(pk=operator.pk).exists()
    r = owner_client.post("/api/auth/delete-account", {"password": "S3cure-pass-42"}, format="json")
    assert r.status_code == 204
    assert not User.objects.filter(pk=operator.pk).exists()
    assert not Threshold.objects.filter(owner_id=operator.pk).exists()  # their settings go too
    assert owner_client.get("/api/auth/me").status_code == 401  # the old sign-in no longer works


def test_admin_cannot_delete_account_here(admin_client, admin):
    r = admin_client.post("/api/auth/delete-account", {"password": "whatever"}, format="json")
    assert r.status_code == 403 and User.objects.filter(pk=admin.pk).exists()


def test_third_device_is_asked_to_log_one_out_first(anon, operator, settings):
    settings.MAX_SESSIONS_PER_ACCOUNT = 2
    from apps.accounts.models import AuthToken

    ua = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36"
    first = anon.post("/api/auth/login", {"username": "asha", "password": "S3cure-pass-42"}, format="json", HTTP_USER_AGENT=ua)
    second = anon.post("/api/auth/login", {"username": "asha", "password": "S3cure-pass-42"}, format="json")
    assert first.status_code == second.status_code == 200
    third = anon.post("/api/auth/login", {"username": "asha", "password": "S3cure-pass-42"}, format="json")
    assert third.status_code == 409 and third.json()["code"] == "session_limit"
    sessions = third.json()["details"]["sessions"]
    assert len(sessions) == 2 and {"id", "device", "createdAt", "lastUsedAt"} <= set(sessions[0])
    assert "Chrome on Android" in {s["device"] for s in sessions}
    assert AuthToken.objects.filter(user=operator).count() == 2  # nothing was issued

    end = next(s["id"] for s in sessions if s["device"] == "Chrome on Android")
    ok = anon.post("/api/auth/login", {"username": "asha", "password": "S3cure-pass-42", "logoutSessionId": end}, format="json")
    assert ok.status_code == 200
    assert AuthToken.objects.filter(user=operator).count() == 2
    # the signed-out device can no longer call the API
    old = APIClient()
    old.credentials(HTTP_AUTHORIZATION=f"Bearer {first.json()['token']}")
    assert old.get("/api/auth/me").status_code == 401


def test_session_limit_needs_the_right_password_and_only_ends_own_sessions(anon, operator, admin_client, settings):
    settings.MAX_SESSIONS_PER_ACCOUNT = 2
    from apps.accounts.models import AuthToken

    from .conftest import make_user

    other = make_user("other")
    foreign = AuthToken.issue(other)[1]
    for _ in range(2):
        assert anon.post("/api/auth/login", {"username": "asha", "password": "S3cure-pass-42"}, format="json").status_code == 200
    wrong = anon.post("/api/auth/login", {"username": "asha", "password": "nope", "logoutSessionId": 1}, format="json")
    assert wrong.status_code == 401 and "sessions" not in wrong.json().get("details", {})
    anon.post("/api/auth/login", {"username": "asha", "password": "S3cure-pass-42", "logoutSessionId": foreign.pk}, format="json")
    assert AuthToken.objects.filter(pk=foreign.pk).exists()


def test_expired_sessions_do_not_count_and_admins_are_not_limited(anon, operator, settings):
    settings.MAX_SESSIONS_PER_ACCOUNT = 2
    from datetime import timedelta

    from django.utils import timezone

    from apps.accounts.models import AuthToken

    from .conftest import make_user

    for _ in range(2):
        AuthToken.issue(operator)
    AuthToken.objects.filter(user=operator).update(expires_at=timezone.now() - timedelta(minutes=1))
    assert anon.post("/api/auth/login", {"username": "asha", "password": "S3cure-pass-42"}, format="json").status_code == 200

    make_user("boss", role="admin")
    for _ in range(4):
        r = anon.post("/api/auth/login", {"username": "boss", "password": "S3cure-pass-42"}, format="json")
        assert r.status_code == 200


def test_ending_a_session_trims_accounts_that_were_already_over_the_limit(anon, operator, settings):
    settings.MAX_SESSIONS_PER_ACCOUNT = 2
    from apps.accounts.models import AuthToken

    ids = [AuthToken.issue(operator)[1].pk for _ in range(5)]
    r = anon.post("/api/auth/login", {"username": "asha", "password": "S3cure-pass-42", "logoutSessionId": ids[0]}, format="json")
    assert r.status_code == 200
    assert AuthToken.objects.filter(user=operator).count() == 2


def test_one_login_allows_one_session_by_default(anon, operator):
    from apps.accounts.models import AuthToken

    body = {"username": "asha", "password": "S3cure-pass-42"}
    first = anon.post("/api/auth/login", body, format="json")
    assert first.status_code == 200
    second = anon.post("/api/auth/login", body, format="json")
    assert second.status_code == 409 and second.json()["code"] == "session_limit"
    assert second.json()["details"]["limit"] == 1
    end = second.json()["details"]["sessions"][0]["id"]
    ok = anon.post("/api/auth/login", {**body, "logoutSessionId": end}, format="json")
    assert ok.status_code == 200 and AuthToken.objects.filter(user=operator).count() == 1
