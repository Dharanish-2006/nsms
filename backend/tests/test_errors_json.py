def test_unknown_url_returns_json_404(anon):
    res = anon.get("/api/does-not-exist")
    assert res.status_code == 404
    assert res.json()["code"] == "not_found"
