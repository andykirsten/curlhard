"""User B darf Daten von User A weder lesen noch ändern (404 statt 403)."""

import pytest

API = "/api/v1"


@pytest.fixture
def world(alice, catalog):
    """Daten von Alice über alle Ressourcen-Typen hinweg."""
    private = alice.post(f"{API}/exercises", json={"name": "Alices Geheimübung"}).json()
    plan = alice.post(f"{API}/plans", json={"name": "Alice-Plan"}).json()
    day = alice.post(f"{API}/plans/{plan['id']}/days", json={"name": "Tag", "weekdays": [1]}).json()
    pe = alice.post(
        f"{API}/plan-days/{day['id']}/exercises", json={"exercise_id": private["id"]}
    ).json()
    session = alice.post(f"{API}/sessions", json={"plan_day_id": day["id"]}).json()
    se = session["exercises"][0]
    st = alice.post(
        f"{API}/session-exercises/{se['id']}/sets", json={"reps": 5, "weight_kg": 60}
    ).json()
    cycle = alice.post(
        f"{API}/cycles", json={"name": "Alice-Zyklus", "start_date": "2026-10-01"}
    ).json()
    body = alice.post(f"{API}/body-weight", json={"weight_kg": 80}).json()
    return {
        "body": body["id"],
        "private": private["id"],
        "plan": plan["id"],
        "day": day["id"],
        "pe": pe["id"],
        "session": session["id"],
        "se": se["id"],
        "set": st["id"],
        "cycle": cycle["id"],
    }


def _cases(w):
    return [
        ("get", f"/exercises/{w['private']}", None),
        ("patch", f"/exercises/{w['private']}", {"name": "gehackt"}),
        ("get", f"/exercises/{w['private']}/note", None),
        ("put", f"/exercises/{w['private']}/note", {"note": "x"}),
        ("get", f"/exercises/{w['private']}/setting", None),
        ("put", f"/exercises/{w['private']}/setting", {"bar_weight_kg": 10}),
        ("get", f"/plans/{w['plan']}", None),
        ("patch", f"/plans/{w['plan']}", {"name": "gehackt"}),
        ("delete", f"/plans/{w['plan']}", None),
        ("post", f"/plans/{w['plan']}/activate", None),
        ("post", f"/plans/{w['plan']}/duplicate", None),
        ("put", f"/plans/{w['plan']}/order", {"ids": [w["day"]]}),
        ("post", f"/plans/{w['plan']}/days", {"name": "X"}),
        ("patch", f"/plan-days/{w['day']}", {"name": "gehackt"}),
        ("delete", f"/plan-days/{w['day']}", None),
        ("put", f"/plan-days/{w['day']}/order", {"ids": [w["pe"]]}),
        ("post", f"/plan-days/{w['day']}/exercises", {"exercise_id": w["private"]}),
        ("patch", f"/plan-exercises/{w['pe']}", {"note": "gehackt"}),
        ("delete", f"/plan-exercises/{w['pe']}", None),
        ("delete", f"/body-weight/{w['body']}", None),
        ("get", f"/sessions/{w['session']}", None),
        ("get", f"/sessions/{w['session']}/previous", None),
        ("get", f"/sessions/{w['session']}/recap", None),
        ("patch", f"/sessions/{w['session']}", {"note": "gehackt"}),
        ("delete", f"/sessions/{w['session']}", None),
        ("post", f"/sessions/{w['session']}/finish", None),
        ("put", f"/sessions/{w['session']}/order", {"ids": [w["se"]]}),
        ("post", f"/sessions/{w['session']}/apply-to-plan", None),
        ("post", f"/sessions/{w['session']}/exercises", {"exercise_id": w["private"]}),
        ("patch", f"/session-exercises/{w['se']}", {"note": "gehackt"}),
        ("delete", f"/session-exercises/{w['se']}", None),
        ("post", f"/session-exercises/{w['se']}/sets", {"reps": 1, "weight_kg": 1}),
        ("patch", f"/sets/{w['set']}", {"reps": 99}),
        ("delete", f"/sets/{w['set']}", None),
        ("get", f"/stats/exercises/{w['private']}/summary", None),
        ("get", f"/stats/exercises/{w['private']}/history", None),
        ("get", f"/stats/exercises/{w['private']}/records", None),
        ("get", f"/stats/exercises/{w['private']}/insights", None),
        ("get", f"/stats/exercises/{w['private']}/log", None),
        ("patch", f"/cycles/{w['cycle']}", {"name": "gehackt"}),
        ("post", f"/cycles/{w['cycle']}/activate", None),
        ("post", f"/cycles/{w['cycle']}/end", None),
        ("delete", f"/cycles/{w['cycle']}", None),
        ("get", f"/public-plans/{w['plan']}", None),
        ("post", f"/public-plans/{w['plan']}/copy", None),
    ]


def test_every_endpoint_hides_foreign_resources(alice, bob, world):
    for method, path, body in _cases(world):
        kwargs = {"json": body} if body is not None else {}
        r = getattr(bob, method)(f"{API}{path}", **kwargs)
        assert r.status_code == 404, f"{method.upper()} {path} -> {r.status_code}"
        assert r.json()["error"]["code"] == "not_found"


def test_owner_data_untouched_after_attacks(alice, bob, world):
    for method, path, body in _cases(world):
        kwargs = {"json": body} if body is not None else {}
        getattr(bob, method)(f"{API}{path}", **kwargs)
    assert alice.get(f"{API}/plans/{world['plan']}").json()["name"] == "Alice-Plan"
    session = alice.get(f"{API}/sessions/{world['session']}").json()
    assert session["note"] == "" and len(session["exercises"][0]["sets"]) == 1
    assert session["exercises"][0]["sets"][0]["reps"] == 5
    assert alice.get(f"{API}/exercises/{world['private']}").json()["name"] == "Alices Geheimübung"
    cycles = alice.get(f"{API}/cycles").json()
    assert [c["name"] for c in cycles] == ["Alice-Zyklus"] and cycles[0]["is_active"] is True


def test_lists_never_leak(alice, bob, world):
    assert bob.get(f"{API}/plans").json() == []
    assert bob.get(f"{API}/sessions").json() == []
    names = {e["name"] for e in bob.get(f"{API}/exercises").json()}
    assert "Alices Geheimübung" not in names
    assert bob.get(f"{API}/today").json()["plan"] is None
    assert bob.get(f"{API}/cycles").json() == []
    assert bob.get(f"{API}/public-plans").json() == []
    overview = bob.get(f"{API}/stats/overview").json()["weeks"]
    assert all(w["volume"] == 0 and w["sessions"] == 0 for w in overview)
    assert bob.get(f"{API}/stats/deload").json() == {"recommended": False, "exercises": []}
    assert bob.get(f"{API}/body-weight").json() == []
    assert bob.get(f"{API}/stats/prs").json() == {"items": []}
    assert all(
        g["sets_per_week"] == 0 for g in bob.get(f"{API}/stats/balance").json()["muscle_groups"]
    )


def test_user_id_in_body_is_ignored(alice, bob):
    me = alice.get(f"{API}/auth/me").json()
    r = bob.post(f"{API}/plans", json={"name": "Meins", "user_id": me["id"]})
    assert r.status_code == 201
    assert [p["name"] for p in bob.get(f"{API}/plans").json()] == ["Meins"]
    assert alice.get(f"{API}/plans").json() == []


def test_stats_of_global_exercise_are_per_user(alice, bob, catalog):
    ex = catalog["bench"]["id"]
    s = alice.post(f"{API}/sessions", json={}).json()
    se = alice.post(f"{API}/sessions/{s['id']}/exercises", json={"exercise_id": ex}).json()
    alice.post(f"{API}/session-exercises/{se['id']}/sets", json={"reps": 5, "weight_kg": 100})
    assert alice.get(f"{API}/stats/exercises/{ex}/summary").json()["session_count"] == 1
    assert bob.get(f"{API}/stats/exercises/{ex}/summary").json()["session_count"] == 0
    assert bob.get(f"{API}/stats/exercises/{ex}/history").json()["points"] == []
    assert bob.get(f"{API}/stats/exercises/{ex}/log").json()["items"] == []
    assert bob.get(f"{API}/stats/exercises/{ex}/insights").json()["lifetime"]["total_sessions"] == 0
    assert len(alice.get(f"{API}/stats/exercises/{ex}/log").json()["items"]) == 1


def test_admin_has_no_access_to_user_data(admin, alice, world):
    assert admin.get(f"{API}/plans/{world['plan']}").status_code == 404
    assert admin.get(f"{API}/sessions/{world['session']}").status_code == 404
    assert admin.patch(f"{API}/exercises/{world['private']}", json={"name": "x"}).status_code == 404


def test_all_user_endpoints_require_login(app, world):
    from fastapi.testclient import TestClient

    anon = TestClient(app, base_url="http://testserver")
    extra = [
        ("get", "/today", None),
        ("post", "/account/import/hevy", None),
        ("get", "/stats/deload", None),
        ("get", "/stats/balance", None),
        ("get", "/stats/prs", None),
        ("get", "/body-weight", None),
        ("post", "/body-weight", {"weight_kg": 80}),
        ("get", "/plans", None),
        ("get", "/cycles", None),
        ("post", "/cycles", {"name": "X", "start_date": "2026-10-01"}),
        ("get", "/users/online", None),
        ("get", "/public-plans", None),
        ("get", f"/users/{world['cycle']}/avatar", None),
        ("put", "/auth/me/avatar", None),
        ("delete", "/auth/me/avatar", None),
        ("get", "/app-config", None),
        ("put", "/admin/app-config", {"kliment_mode": True}),
    ]
    for method, path, body in _cases(world) + extra:
        kwargs = {"json": body} if body is not None else {}
        r = getattr(anon, method)(f"{API}{path}", **kwargs)
        assert r.status_code == 401, f"{method.upper()} {path} -> {r.status_code}"
