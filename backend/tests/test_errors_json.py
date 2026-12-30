import pytest


def test_unknown_url_returns_json_404(anon):
    res = anon.get("/api/does-not-exist")
    assert res.status_code == 404
    assert res.json()["code"] == "not_found"


@pytest.mark.django_db
def test_health_check_answers_on_loopback(anon):
    res = anon.get("/api/healthz", HTTP_HOST="127.0.0.1:8000")
    assert res.status_code == 200
