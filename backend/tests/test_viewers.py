from apps.accounts.models import AuthToken, User
from apps.alerts.models import PushDevice, Threshold
from apps.plants.models import Gateway, Machine, Plant

from .conftest import client_for, connect, make_user

PW = "Another-pass-77"


def _mill(name, district, gw_name, owner):
    plant = Plant.objects.create(name=name, state="Tamil Nadu" if district else "", district=district)
    gw = Gateway(name=gw_name, plant=plant)
    gw.save()
    Machine.objects.create(id=f"{name}-m1", name="Sheller", type="sheller", rated_kw=30, gateway=gw, meter_id="1")
    connect(owner, gw)
    return plant


def _viewer(admin_client, role, district="Salem", username="dist1"):
    r = admin_client.post(
        "/api/admin-portal/viewers",
        {"role": role, "username": username, "password": PW, "state": "Tamil Nadu", "district": district},
        format="json",
    )
    assert r.status_code == 201, r.content
    return User.objects.get(pk=r.json()["id"])


def test_district_owner_sees_only_their_district(admin_client, operator, other_user):
    _mill("Salem Mill", "Salem", "gw-s", operator)
    _mill("Erode Mill", "Erode", "gw-e", other_user)
    _mill("Unplaced Mill", "", "gw-u", make_user("zed"))
    c = client_for(_viewer(admin_client, "district_owner"))
    assert c.get("/api/plants").json() == ["Salem Mill"]
    names = {m["name"] for m in c.get("/api/machines").json()["machines"]}
    assert len(names) == 1
    assert c.get("/api/machines?plant=Erode Mill").json()["machines"] == []


def test_state_owner_sees_every_mill_in_the_state(admin_client, operator, other_user):
    _mill("Salem Mill", "Salem", "gw-s", operator)
    _mill("Erode Mill", "Erode", "gw-e", other_user)
    _mill("Unplaced Mill", "", "gw-u", make_user("zed"))
    s = _viewer(admin_client, "state_owner", district="", username="state1")
    assert sorted(client_for(s).get("/api/plants").json()) == ["Erode Mill", "Salem Mill"]


def test_viewers_cannot_change_anything(admin_client, operator):
    _mill("Salem Mill", "Salem", "gw-s", operator)
    Threshold.objects.create(owner=operator, param="powerFactor", machine=None, limit=0.8)
    v = _viewer(admin_client, "district_owner")
    c = client_for(v)
    assert c.get("/api/thresholds").json() == []
    assert not Threshold.objects.filter(owner=v).exists()
    body = {"param": "powerFactor", "limit": 0.5}
    assert c.post("/api/thresholds", body, format="json").status_code == 403
    t = Threshold.objects.get(owner=operator)
    assert c.put(f"/api/thresholds/{t.pk}", body, format="json").status_code == 403
    assert c.delete(f"/api/thresholds/{t.pk}").status_code == 403
    assert c.put("/api/settings/notifications", {"alertsEnabled": False, "autoReports": False, "reportFrequency": "daily"}, format="json").status_code == 403
    assert c.post("/api/plants/rename", {"name": "Salem Mill", "newName": "X"}, format="json").status_code == 403
    assert c.post("/api/push/subscribe", {"kind": "fcm", "token": "t"}, format="json").status_code == 403
    assert c.post("/api/auth/delete-account", {"password": PW}, format="json").status_code == 403
    assert not PushDevice.objects.exists()
    assert Plant.objects.filter(name="Salem Mill").exists()
    # and cannot reach the admin portal
    assert c.get("/api/admin-portal/users").status_code == 403


def test_viewer_reads_reports_and_alerts_across_mills(admin_client, operator, other_user):
    _mill("Salem Mill", "Salem", "gw-s", operator)
    _mill("Erode Mill", "Erode", "gw-e", other_user)
    s = client_for(_viewer(admin_client, "state_owner", district="", username="state1"))
    assert s.get("/api/alerts").status_code == 200
    assert s.get("/api/reports/analytics?plant=Salem Mill&range=today").status_code == 200
    assert s.get("/api/reports/analytics?plant=Nowhere&range=today").status_code in (200, 404, 422)


def test_viewer_login_is_one_session_and_admin_controls_them(admin_client, anon):
    v = _viewer(admin_client, "district_owner")
    body = {"username": "dist1", "password": PW}
    assert anon.post("/api/auth/login", body, format="json").json()["user"]["role"] == "district_owner"
    assert anon.post("/api/auth/login", body, format="json").status_code == 409

    assert admin_client.patch(f"/api/admin-portal/viewers/{v.pk}", {"district": "Erode"}, format="json").status_code == 200
    v.refresh_from_db()
    assert v.district == "Erode"
    assert admin_client.patch(f"/api/admin-portal/viewers/{v.pk}", {"district": "Atlantis"}, format="json").status_code == 422
    assert admin_client.patch(f"/api/admin-portal/viewers/{v.pk}", {"active": False}, format="json").status_code == 200
    assert not AuthToken.objects.filter(user=v).exists()
    assert anon.post("/api/auth/login", body, format="json").status_code == 401
    assert admin_client.delete(f"/api/admin-portal/viewers/{v.pk}").status_code == 204
    assert not User.objects.filter(pk=v.pk).exists()


def test_viewer_needs_a_valid_area(admin_client):
    bad = {"role": "district_owner", "username": "d2", "password": PW, "state": "Tamil Nadu", "district": ""}
    assert admin_client.post("/api/admin-portal/viewers", bad, format="json").status_code == 422
    bad["district"] = "Mumbai"
    assert admin_client.post("/api/admin-portal/viewers", bad, format="json").status_code == 422
    assert admin_client.post("/api/admin-portal/viewers", {**bad, "role": "state_owner", "state": "Goa"}, format="json").status_code == 422


def test_admin_sets_a_mills_location(admin_client, operator, user_client):
    p = _mill("Salem Mill", "", "gw-s", operator)
    listed = admin_client.get("/api/admin-portal/plants").json()
    assert listed["plants"][0]["name"] == "Salem Mill" and "Tamil Nadu" in listed["locations"]
    r = admin_client.put(f"/api/admin-portal/plants/{p.pk}/location", {"state": "Tamil Nadu", "district": "Salem"}, format="json")
    assert r.status_code == 200
    p.refresh_from_db()
    assert (p.state, p.district) == ("Tamil Nadu", "Salem")
    assert admin_client.put(f"/api/admin-portal/plants/{p.pk}/location", {"state": "Tamil Nadu", "district": "Nope"}, format="json").status_code == 422
    assert user_client.put(f"/api/admin-portal/plants/{p.pk}/location", {"state": "", "district": ""}, format="json").status_code == 403
    assert admin_client.put(f"/api/admin-portal/plants/{p.pk}/location", {"state": "", "district": ""}, format="json").status_code == 200  # cleared


def test_sub_accounts_and_viewers_do_not_mix(admin_client, operator):
    v = _viewer(admin_client, "district_owner")
    assert admin_client.post(f"/api/admin-portal/users/{v.pk}/sub-accounts", {"username": "x1x", "password": PW}, format="json").status_code == 404


def test_viewer_ignores_a_gateway_nobody_is_connected_to(admin_client, operator):
    plant = _mill("Salem Mill", "Salem", "gw-s", operator)
    spare = Gateway(name="spare", plant=plant)  # same plant name, no owner connected
    spare.save()
    Machine.objects.create(id="spare-m1", name="Meter 2", type="sheller", rated_kw=0, gateway=spare, meter_id="2")
    c = client_for(_viewer(admin_client, "district_owner"))
    ids = [m["id"] for m in c.get("/api/machines?plant=Salem Mill").json()["machines"]]
    assert ids == ["Salem Mill-m1"]
    assert client_for(operator).get("/api/machines?plant=Salem Mill").json()["machines"][0]["id"] == "Salem Mill-m1"


def test_mills_list_for_area_owners(admin_client, operator, other_user, user_client):
    _mill("Salem Mill", "Salem", "gw-s", operator)
    _mill("Erode Mill", "Erode", "gw-e", other_user)
    c = client_for(_viewer(admin_client, "district_owner"))
    rows = c.get("/api/mills").json()
    assert [r["name"] for r in rows] == ["Salem Mill"]
    assert rows[0]["district"] == "Salem" and rows[0]["machines"] == 1 and rows[0]["owner"]
    s = client_for(_viewer(admin_client, "state_owner", district="", username="st1"))
    assert [r["name"] for r in s.get("/api/mills").json()] == ["Erode Mill", "Salem Mill"]
    assert user_client.get("/api/mills").json() == []  # owners have no use for it
