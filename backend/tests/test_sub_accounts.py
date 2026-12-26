import pytest

from apps.accounts.models import AdminAuditLog, AuthToken, User
from apps.alerts.models import PushDevice, Threshold
from apps.common import push as push_service

from .conftest import client_for, connect, make_user

PW = "S3cure-pass-42"
NEW = {"username": "asha.shift2", "fullName": "Night shift", "password": "Another-pass-77"}


def _subs(owner, admin_client):
    return admin_client.get(f"/api/admin-portal/users/{owner.pk}/sub-accounts").json()


def _create(admin_client, owner, **extra):
    return admin_client.post(f"/api/admin-portal/users/{owner.pk}/sub-accounts", {**NEW, **extra}, format="json")


def test_admin_needs_a_count_before_creating_sub_accounts(admin_client, operator):
    assert _create(admin_client, operator).status_code == 409
    assert admin_client.put(
        f"/api/admin-portal/users/{operator.pk}/sub-account-limit", {"limit": 2}, format="json"
    ).status_code == 200
    r = _create(admin_client, operator)
    assert r.status_code == 201 and r.json()["username"] == "asha.shift2"
    assert _subs(operator, admin_client)["limit"] == 2
    assert len(_subs(operator, admin_client)["accounts"]) == 1
    assert _create(admin_client, operator, username="second", password="Another-pass-77").status_code == 201
    assert _create(admin_client, operator, username="third").status_code == 409  # count used up
    assert AdminAuditLog.objects.filter(action="sub_account_created").count() == 2
    # the count cannot go below what exists
    low = admin_client.put(f"/api/admin-portal/users/{operator.pk}/sub-account-limit", {"limit": 1}, format="json")
    assert low.status_code == 409


def test_only_admin_manages_sub_accounts(user_client, operator, admin_client):
    operator.sub_account_limit = 1
    operator.save()
    assert user_client.post(f"/api/admin-portal/users/{operator.pk}/sub-accounts", NEW, format="json").status_code == 403
    _create(admin_client, operator)
    sub = operator.sub_accounts.get()
    assert user_client.delete(f"/api/admin-portal/sub-accounts/{sub.pk}").status_code == 403


def test_sub_account_sees_and_edits_the_owners_mill(admin_client, operator, gateway):
    connect(operator, gateway)
    operator.sub_account_limit = 1
    operator.save()
    _create(admin_client, operator)
    sub = operator.sub_accounts.get()
    c = client_for(sub)
    assert c.get("/api/plants").json() == [gateway.plant.name]
    mine = Threshold.objects.create(owner=operator, param="powerFactor", machine=None, limit=0.8)
    rows = c.get("/api/thresholds").json()
    assert str(mine.pk) in {str(t["id"]) for t in rows}
    # a change by the sub-account is the owner's change
    r = c.put(f"/api/thresholds/{mine.pk}", {"param": "powerFactor", "limit": 0.7}, format="json")
    assert r.status_code == 200
    mine.refresh_from_db()
    assert mine.limit == 0.7 and not Threshold.objects.filter(owner=sub).exists()


def test_sub_account_cannot_delete_the_owner_and_is_not_an_owner(admin_client, operator, gateway):
    operator.sub_account_limit = 1
    operator.save()
    _create(admin_client, operator)
    sub = operator.sub_accounts.get()
    r = client_for(sub).post("/api/auth/delete-account", {"password": NEW["password"]}, format="json")
    assert r.status_code == 403 and User.objects.filter(pk=sub.pk).exists()
    # it never appears as an owner to approve or assign
    ids = [u["id"] for u in admin_client.get("/api/admin-portal/users").json()]
    assert str(sub.pk) not in ids and str(operator.pk) in ids
    assign = admin_client.post(
        "/api/admin-portal/assignments", {"userId": sub.pk, "gatewayId": str(gateway.pk)}, format="json"
    )
    assert assign.status_code == 409


def test_each_login_gets_one_session(admin_client, operator, anon):
    operator.sub_account_limit = 1
    operator.save()
    _create(admin_client, operator)
    for who, pw in (("asha", PW), ("asha.shift2", NEW["password"])):
        body = {"username": who, "password": pw}
        assert anon.post("/api/auth/login", body, format="json").status_code == 200
        again = anon.post("/api/auth/login", body, format="json")
        assert again.status_code == 409 and again.json()["code"] == "session_limit"
    # owner and sub-account are separate logins: both can be in at once
    assert AuthToken.objects.filter(user=operator).count() == 1
    assert AuthToken.objects.filter(user__username="asha.shift2").count() == 1


def test_disable_password_reset_and_remove(admin_client, operator, anon):
    operator.sub_account_limit = 1
    operator.save()
    sub_id = _create(admin_client, operator).json()["id"]
    body = {"username": "asha.shift2", "password": NEW["password"]}
    token = anon.post("/api/auth/login", body, format="json").json()["token"]
    live = client_for(User.objects.get(pk=sub_id))
    live.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
    assert live.get("/api/auth/me").status_code == 200

    assert admin_client.patch(f"/api/admin-portal/sub-accounts/{sub_id}", {"active": False}, format="json").status_code == 200
    assert live.get("/api/auth/me").status_code == 401  # signed out at once
    assert anon.post("/api/auth/login", body, format="json").status_code == 401
    admin_client.patch(f"/api/admin-portal/sub-accounts/{sub_id}", {"active": True, "password": "Brand-new-pass-9"}, format="json")
    assert anon.post("/api/auth/login", body, format="json").status_code == 401  # old password
    assert anon.post("/api/auth/login", {**body, "password": "Brand-new-pass-9"}, format="json").status_code == 200

    assert admin_client.delete(f"/api/admin-portal/sub-accounts/{sub_id}").status_code == 204
    assert not User.objects.filter(pk=sub_id).exists()
    assert _create(admin_client, operator).status_code == 201  # the place is free again


def test_sub_account_stops_when_the_owner_is_rejected_or_deleted(admin_client, operator, anon):
    operator.sub_account_limit = 1
    operator.save()
    _create(admin_client, operator)
    operator.status = User.Status.REJECTED
    operator.save()
    r = anon.post("/api/auth/login", {"username": "asha.shift2", "password": NEW["password"]}, format="json")
    assert r.status_code == 403
    operator.delete()
    assert not User.objects.filter(username="asha.shift2").exists()


def test_alert_pushes_reach_sub_account_devices(admin_client, operator):
    operator.sub_account_limit = 1
    operator.save()
    _create(admin_client, operator)
    sub = operator.sub_accounts.get()
    PushDevice.objects.create(owner=operator, endpoint="fcm-owner", kind="fcm")
    PushDevice.objects.create(owner=sub, endpoint="fcm-sub", kind="fcm")
    other = make_user("ravi")
    PushDevice.objects.create(owner=other, endpoint="fcm-other", kind="fcm")
    assert push_service.send_to_owner(operator.pk, "t", "b") == 2


def test_duplicate_username_and_weak_password_are_refused(admin_client, operator):
    operator.sub_account_limit = 3
    operator.save()
    assert _create(admin_client, operator, username="asha").status_code == 409
    assert _create(admin_client, operator, password="123").status_code == 422


def test_username_and_password_are_made_up_when_left_out(admin_client, operator, anon):
    operator.sub_account_limit = 2
    operator.save()
    r1 = admin_client.post(f"/api/admin-portal/users/{operator.pk}/sub-accounts", {}, format="json")
    assert r1.status_code == 201, r1.content
    a = r1.json()
    assert a["username"] == "asha.1" and len(a["password"]) >= 10
    r2 = admin_client.post(f"/api/admin-portal/users/{operator.pk}/sub-accounts", {}, format="json").json()
    assert r2["username"] == "asha.2" and r2["password"] != a["password"]
    assert anon.post("/api/auth/login", {"username": a["username"], "password": a["password"]}, format="json").status_code == 200
    # a new password on request, shown once
    new = admin_client.patch(f"/api/admin-portal/sub-accounts/{a['id']}", {"generatePassword": True}, format="json").json()
    assert new["password"] and new["password"] != a["password"]
    assert anon.post("/api/auth/login", {"username": a["username"], "password": a["password"]}, format="json").status_code == 401
    assert anon.post("/api/auth/login", {"username": a["username"], "password": new["password"]}, format="json").status_code == 200
    # listing never shows passwords
    assert all("password" not in x for x in _subs(operator, admin_client)["accounts"])


def test_disabled_sub_account_gets_no_pushes(admin_client, operator):
    operator.sub_account_limit = 1
    operator.save()
    sub_id = _create(admin_client, operator).json()["id"]
    sub = User.objects.get(pk=sub_id)
    PushDevice.objects.create(owner=operator, endpoint="fcm-owner", kind="fcm")
    PushDevice.objects.create(owner=sub, endpoint="fcm-sub", kind="fcm")
    assert push_service.send_to_owner(operator.pk, "t", "b") == 2
    admin_client.patch(f"/api/admin-portal/sub-accounts/{sub_id}", {"active": False}, format="json")
    assert push_service.send_to_owner(operator.pk, "t", "b") == 1
