"""Planning reuses repeated legs without retaining paths across condition changes."""
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch


SPEC = importlib.util.spec_from_file_location("alpine_backend_path_cache", Path(__file__).parents[1] / "app" / "backend.py")
backend = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(backend)


def scenario(vehicle_count=1, targets=("B", "C")):
    state = backend.sample_state()
    state["nodes"] = [
        dict(id=node_id, name=node_id, type="depot" if node_id == "A" else "delivery",
             lon=120 + i * .01, lat=30, x=i * 100, y=0)
        for i, node_id in enumerate(("A", "B", "C"))
    ]
    state["roads"] = [
        dict(id=rid, name=rid, **{"from": start, "to": end}, length_km=length,
             status="passable", operational_status="passable", operational_reason="已核验",
             reason="已核验", directed=False, weather={})
        for rid, start, end, length in (("AB", "A", "B", 1), ("BC", "B", "C", 2), ("AC", "A", "C", 2))
    ]
    state["vehicles"] = [
        dict(id=f"V{i}", name="配送车", node_id="A", road_id=None, battery=100,
             load_kg=0, capacity_kg=80, online=True, status="idle")
        for i in range(vehicle_count)
    ]
    state["orders"] = [
        dict(id=f"O{i}-{target}", node_id=target, vehicle_id=f"V{i}", status="loaded",
             window_end="2026-10-21T23:00:00+08:00")
        for i in range(vehicle_count) for target in targets
    ]
    state["observations"] = []
    state["events"] = []
    state["telemetry"] = []
    return state


class PlanPathCacheTest(unittest.TestCase):
    def test_repeated_vehicle_legs_are_searched_once_per_plan(self):
        state = scenario(vehicle_count=12)
        with patch.object(backend, "_routing_graph", wraps=backend._routing_graph) as graph_builds, \
             patch.object(backend, "_shortest_path_in_graph", wraps=backend._shortest_path_in_graph) as searches:
            routes = backend.make_plan(state)["plan"]["routes"]
        self.assertEqual(graph_builds.call_count, 1)
        self.assertEqual(searches.call_count, 2)
        self.assertEqual(len(routes), 12)
        for route in routes:
            self.assertEqual(route["status"], "ready")
            self.assertEqual(route["nodes"], ["A", "B", "C"])
            self.assertEqual(route["road_ids"], ["AB", "BC"])
            self.assertEqual(route["distance_km"], 3)
            self.assertEqual([stop["eta_minutes"] for stop in route["stops"]], [3.3, 10])
        routes[0]["nodes"].append("unrelated edit")
        self.assertEqual(routes[1]["nodes"], ["A", "B", "C"])

    def test_new_plan_uses_updated_road_status(self):
        state = scenario(targets=("B",))
        first = backend.make_plan(state)["plan"]["routes"][0]
        self.assertEqual(first["road_ids"], ["AB"])
        state["roads"][0]["operational_status"] = "blocked"
        second = backend.make_plan(state)["plan"]["routes"][0]
        self.assertEqual(second["status"], "ready")
        self.assertEqual(second["road_ids"], ["AC", "BC"])
        self.assertEqual(second["distance_km"], 4)
        self.assertEqual(first["road_ids"], ["AB"])

    def test_new_plan_excludes_newly_expired_weather(self):
        state = scenario(targets=("B",))
        state["roads"][0]["weather"] = {"visibility": dict(value=1000, unit="m",
            measured_at="2026-10-20T09:41:00+08:00", ttl_seconds=60)}
        first = backend.make_plan(state)["plan"]["routes"][0]
        self.assertEqual(first["road_ids"], ["AB"])
        state["meta"]["clock"] = "2026-10-20T09:43:00+08:00"
        second = backend.make_plan(state)["plan"]["routes"][0]
        self.assertEqual(state["roads"][0]["status"], "unknown")
        self.assertEqual(second["road_ids"], ["AC", "BC"])

    def test_unreachable_directed_legs_are_cached_without_allowing_reverse_travel(self):
        state = scenario(vehicle_count=12, targets=("A",))
        state["roads"][0]["directed"] = True
        for road in state["roads"][1:]:
            road["operational_status"] = "blocked"
        for vehicle in state["vehicles"]:
            vehicle["node_id"] = "B"
        with patch.object(backend, "_shortest_path_in_graph", wraps=backend._shortest_path_in_graph) as searches:
            routes = backend.make_plan(state)["plan"]["routes"]
        self.assertEqual(searches.call_count, 1)
        for route in routes:
            self.assertEqual(route["status"], "hold")
            self.assertIn("无可达路径", route["reason"])
            self.assertEqual(route["road_ids"], [])
        self.assertEqual(backend.shortest_path(state, "A", "B"), (1, ["A", "B"], ["AB"]))
        self.assertIsNone(backend.shortest_path(state, "B", "A"))


if __name__ == "__main__":
    unittest.main()
