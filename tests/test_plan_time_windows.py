"""Regression checks for arrival times at individual delivery stops."""
import importlib.util
from pathlib import Path
import unittest


SPEC = importlib.util.spec_from_file_location("alpine_backend_plan", Path(__file__).parents[1] / "app" / "backend.py")
backend = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(backend)


def scenario(first_deadline, second_deadline):
    state = backend.sample_state()
    state["nodes"] = [
        dict(id="A", name="配送站", type="depot", lon=120.0, lat=30.0, x=0, y=0),
        dict(id="B", name="第一站", type="delivery", lon=120.01, lat=30.0, x=100, y=0),
        dict(id="C", name="第二站", type="delivery", lon=120.02, lat=30.0, x=200, y=0),
    ]
    state["roads"] = [
        dict(id=rid, name=rid, **{"from": start, "to": end}, length_km=3,
             status="passable", operational_status="passable", operational_reason="已核验",
             reason="已核验", directed=False, weather={})
        for rid, start, end in (("AB", "A", "B"), ("BC", "B", "C"))
    ]
    state["vehicles"] = [dict(id="V1", name="配送车", node_id="A", road_id=None,
                              battery=100, load_kg=0, capacity_kg=80, online=True, status="idle")]
    state["orders"] = [
        dict(id="O1", node_id="B", vehicle_id="V1", status="loaded", window_end=first_deadline),
        dict(id="O2", node_id="C", vehicle_id="V1", status="loaded", window_end=second_deadline),
    ]
    return state


class PlanTimeWindowTest(unittest.TestCase):
    def test_earlier_stop_uses_its_own_arrival_time(self):
        state = scenario("2026-10-20T09:52:00+08:00", "2026-10-20T10:03:00+08:00")
        route = backend.make_plan(state)["plan"]["routes"][0]
        self.assertEqual(route["status"], "ready")
        self.assertEqual(route["eta_minutes"], 20)
        self.assertEqual([stop["eta_minutes"] for stop in route["stops"]], [10, 20])
        self.assertEqual([stop["late_order_ids"] for stop in route["stops"]], [[], []])

    def test_late_order_is_identified_at_its_stop(self):
        state = scenario("2026-10-20T09:50:00+08:00", "2026-10-20T10:03:00+08:00")
        route = backend.make_plan(state)["plan"]["routes"][0]
        self.assertEqual(route["status"], "hold")
        self.assertEqual(route["stops"][0]["late_order_ids"], ["O1"])
        self.assertEqual(route["stops"][1]["late_order_ids"], [])

    def test_unreachable_stop_keeps_reachability_reason(self):
        state = scenario("2026-10-20T09:50:00+08:00", "2026-10-20T10:03:00+08:00")
        state["roads"][1].update(status="blocked", operational_status="blocked")
        route = backend.make_plan(state)["plan"]["routes"][0]
        self.assertEqual(route["status"], "hold")
        self.assertIn("无可达路径", route["reason"])
        self.assertEqual(len(route["stops"]), 1)


if __name__ == "__main__":
    unittest.main()
