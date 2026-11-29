from tests.test_sessions import iso
from tests.test_stats_api import log

API = "/api/v1"


def _recap(c, session):
    r = c.get(f"{API}/sessions/{session['id']}/recap")
    assert r.status_code == 200
    return r.json()


def test_recap_compares_with_previous_session_and_marks_prs(alice, catalog):
    bench = catalog["bench"]["id"]
    first = log(alice, bench, 10, [(5, 100)])
    second = log(alice, bench, 3, [(5, 110), (5, 110), (10, 40, True)])
    recap = _recap(alice, second)
    chest = recap["muscles"][0]
    assert (chest["name"], chest["primary"], chest["sets"]) == ("Brust", True, 2.0)
    assert chest["volume_delta_pct"] == 120.0
    assert chest["top_set"] == {"reps": 5, "weight_kg": 110.0}
    assert recap["pr_count"] >= 1 and chest["prs"][0]["exercise_name"] == "Bankdrücken"
    assert recap["total_sets"] == 2 and recap["duration_sec"] is None and recap["title"] is None
    # das erste Training kennt die späteren Rekorde nicht
    old = _recap(alice, first)
    assert old["pr_count"] == 0 and old["muscles"][0]["volume_delta_pct"] is None


def test_recap_of_session_without_sets_is_empty(alice):
    s = alice.post(f"{API}/sessions", json={"started_at": iso(1)}).json()
    alice.post(f"{API}/sessions/{s['id']}/finish")
    recap = _recap(alice, s)
    assert recap["muscles"] == [] and recap["total_sets"] == 0
    assert recap["duration_sec"] is not None
