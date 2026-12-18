"""Pure telemetry and geometry invariants; no live device or user database."""
import copy
import importlib.util
from pathlib import Path
import unittest

SPEC = importlib.util.spec_from_file_location("alpine_telemetry", Path(__file__).parents[1] / "app" / "telemetry.py")
telemetry = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(telemetry)


def state():
    return {"meta": {"clock": "2026-10-20T09:41:00+08:00", "mode": "simulation"},
            "map": {"bounds": {"west": -.001, "south": -.001, "east": .011, "north": .011}},
            "nodes": [{"id": "A", "lon": 0, "lat": 0, "x": 83.333, "y": 641.666},
                      {"id": "B", "lon": .01, "lat": .01, "x": 916.666, "y": 58.333}],
            "roads": [{"id": "R", "from": "A", "to": "B", "directed": False, "status": "passable",
                       "coordinates": [[0, 0], [.01, 0], [.01, .01]]}], "vehicles": [], "sources": []}


def record(identifier="GPS-1", measured_at="2026-10-20T09:40:50+08:00", **kwargs):
    result = {"id": identifier, "vehicle_id": "CAR-1", "lon": .01, "lat": .005,
              "measured_at": measured_at, "source": "测试轨迹文件", "speed_kmh": 12,
              "accuracy_m": 5, "heading": 0}
    result.update(kwargs)
    return result


class TelemetryTest(unittest.TestCase):
    def test_bent_road_matches_and_interpolates_actual_polyline(self):
        s = state()
        result = telemetry.ingest(s, {"records": [record()]})
        v = s["vehicles"][0]
        self.assertEqual(result["imported"], 1)
        self.assertEqual(v["road_id"], "R")
        self.assertAlmostEqual(v["progress"], .75, places=5)
        self.assertAlmostEqual(v["lon"], .01, places=7)
        self.assertAlmostEqual(v["lat"], .005, places=7)
        self.assertTrue(v["online"])
        self.assertFalse(v["position_stale"])
        self.assertFalse(v["battery_known"])

    def test_preview_and_failed_batch_do_not_mutate(self):
        s = state(); before = copy.deepcopy(s)
        result = telemetry.normalize_records(s, {"records": [record()]}, apply=False)
        self.assertEqual(s, before)
        self.assertTrue(result["preview"])
        with self.assertRaises(telemetry.TelemetryError) as error:
            telemetry.ingest(s, {"records": [record(), record("bad", lon="oops")]})
        self.assertEqual(error.exception.errors[0]["row"], 2)
        self.assertEqual(s, before)

    def test_duplicate_and_out_of_order_preserve_latest(self):
        s = state()
        telemetry.ingest(s, {"records": [record()]})
        latest = copy.deepcopy(s["vehicles"][0])
        result = telemetry.ingest(s, {"records": [record(), record("GPS-OLD", "2026-10-20T09:40:40+08:00", battery=1, lat=.002)]})
        self.assertEqual(result["skipped"], 1)
        self.assertEqual(result["ignored"], 1)
        self.assertEqual(len(s["telemetry"]), 2)
        self.assertFalse(s["telemetry"][-1]["applied"])
        self.assertEqual(s["vehicles"][0], latest)

    def test_unmatched_point_is_not_teleported(self):
        s = state()
        telemetry.ingest(s, {"records": [record(lon=.1, lat=.1)]})
        v = s["vehicles"][0]
        self.assertIsNone(v["road_id"])
        self.assertIsNone(v["node_id"])
        self.assertEqual(v["match_status"], "unmatched")
        self.assertEqual(v["status"], "hold")
        self.assertEqual(v["lon"], .1)
        self.assertEqual(v["lat"], .1)
        self.assertGreater(v["x"], 1000)

    def test_directed_road_heading_conflict_and_bidirectional_reverse(self):
        s = state(); s["roads"][0]["directed"] = True
        telemetry.ingest(s, {"records": [record(heading=180)]})
        self.assertEqual(s["vehicles"][0]["match_status"], "unmatched")
        s = state()
        telemetry.ingest(s, {"records": [record(heading=180)]})
        v = s["vehicles"][0]
        self.assertEqual(v["direction"], "reverse")
        self.assertAlmostEqual(v["progress"], .25, places=5)
        self.assertAlmostEqual(v["lon"], .01, places=7)
        self.assertAlmostEqual(v["lat"], .005, places=7)

    def test_freshness_and_offline_and_future_rejection(self):
        s = state()
        telemetry.ingest(s, {"records": [record(measured_at="2026-10-20T09:40:00+08:00")]})
        self.assertTrue(s["vehicles"][0]["online"])
        self.assertTrue(s["vehicles"][0]["position_stale"])
        s["meta"]["clock"] = "2026-10-20T09:43:00+08:00"
        telemetry.refresh_status(s)
        self.assertFalse(s["vehicles"][0]["online"])
        self.assertEqual(s["vehicles"][0]["status"], "offline")
        with self.assertRaises(telemetry.TelemetryError):
            telemetry.ingest(s, {"records": [record("FUTURE", "2026-10-20T10:00:00+08:00")]})

    def test_legacy_midroad_position_remains_exact(self):
        s = state(); s.pop("map"); s["roads"][0].pop("coordinates")
        s["vehicles"] = [{"id": "DEMO", "road_id": "R", "progress": .46, "direction": "forward", "speed_kmh": 12}]
        telemetry.refresh_positions(s)
        self.assertEqual(s["vehicles"][0]["lon"], .0046)
        self.assertEqual(s["vehicles"][0]["lat"], .0046)
        self.assertEqual(s["vehicles"][0]["x"], round(83.333 + .46 * (916.666 - 83.333), 6))

    def test_matched_trace_uses_legacy_map_canvas_coordinates(self):
        s = state(); s["roads"][0].pop("coordinates")
        telemetry.ingest(s, {"records": [record(lon=.0046, lat=.0046, heading=45)]})
        row, vehicle = s["telemetry"][0], s["vehicles"][0]
        self.assertEqual(row["x"], vehicle["x"])
        self.assertEqual(row["y"], vehicle["y"])
        self.assertEqual(row["matched_x"], vehicle["x"])


if __name__ == "__main__":
    unittest.main()
