"""Integration checks for the local API and domain invariants."""
import base64
import importlib.util
import json
from pathlib import Path
import tempfile
import threading
import unittest
import urllib.error
import urllib.request

SPEC = importlib.util.spec_from_file_location("alpine_backend", Path(__file__).parents[1] / "app" / "backend.py")
backend = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(backend)


class ApiTest(unittest.TestCase):
    def setUp(self):
        scratch = Path(__file__).resolve().parents[1] / ".test-work"
        scratch.mkdir(exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=scratch)
        self.server = backend.create_server(data_dir=self.temp.name, static_dir=Path(__file__).parents[1] / "app" / "static")
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = "http://127.0.0.1:" + str(self.server.server_address[1])

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.temp.cleanup()

    def request(self, endpoint="/api/state", body=None, headers=None):
        request = urllib.request.Request(self.url + endpoint, data=json.dumps(body).encode() if body is not None else None,
                                         headers={"Content-Type": "application/json", **(headers or {})})
        try:
            with urllib.request.urlopen(request) as response: return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)

    def test_full_obstacle_replan_clearance_loop(self):
        _, initial = self.request()
        location = next(v for v in initial["vehicles"] if v["id"] == "AV02")
        _, closed = self.request("/api/scenario", {"step": "obstacle"})
        held = next(v for v in closed["state"]["vehicles"] if v["id"] == "AV02")
        self.assertEqual(held["status"], "hold")
        self.assertEqual((held["x"], held["y"], held["progress"]), (location["x"], location["y"], .46))
        _, planned = self.request("/api/plan", {})
        plan = planned["plan"]
        self.assertEqual(plan["status"], "partial")
        av2 = next(r for r in plan["routes"] if r["vehicle_id"] == "AV02")
        av3 = next(r for r in plan["routes"] if r["vehicle_id"] == "AV03")
        self.assertEqual(av2["status"], "hold")
        self.assertEqual(av3["nodes"], ["DEP", "FOREST", "RIDGE", "CHARGE"])
        self.assertNotIn("R04", av3["road_ids"])
        status, sent = self.request("/api/dispatch", {"plan_id": plan["id"]})
        self.assertEqual(status, 200)
        self.assertEqual(sent["plan"]["status"], "dispatched")
        self.assertEqual(next(v for v in sent["state"]["vehicles"] if v["id"] == "AV02")["status"], "hold")
        status, _ = self.request("/api/events", {"type": "clearance", "road_id": "R04"})
        self.assertEqual(status, 400)
        _, cleared = self.request("/api/events", {"type": "clearance", "road_id": "R04", "confirmed": True})
        self.assertEqual(cleared["state"]["stats"]["open_events"], 0)
        self.assertEqual(next(r for r in cleared["state"]["roads"] if r["id"] == "R04")["status"], "passable")

    def test_image_does_not_refresh_weather(self):
        _, state = self.request("/api/advance", {"seconds": 1200})
        r = state["state"]["roads"][0]
        self.assertFalse(r["weather"]["snow_depth"]["fresh"])
        measured = r["weather"]["snow_depth"]["measured_at"]
        # Tiny valid PNG from standard test data; no inference runs.
        image = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII="
        status, uploaded = self.request("/api/images", {"name": "test.png", "base64": image, "vehicle_id": "AV01", "road_id": "R01", "captured_at": backend.CLOCK, "width": 1, "height": 1})
        self.assertEqual(status, 200)
        weather = uploaded["state"]["roads"][0]["weather"]
        self.assertEqual(weather["snow_depth"]["measured_at"], measured)
        self.assertFalse(weather["snow_depth"]["fresh"])
        with urllib.request.urlopen(self.url + uploaded["image"]["url"]) as response:
            self.assertEqual(response.read(), base64.b64decode(image))

    def test_import_atomic_duplicate_and_field_freshness(self):
        row = dict(id="OBS-NEW", road_id="R04", field="temperature", value=-3, measured_at=backend.CLOCK, source="test")
        status, result = self.request("/api/import", {"kind": "observations", "records": [row, row]})
        self.assertEqual(status, 200)
        self.assertEqual((result["imported"], result["skipped"]), (1, 1))
        weather = next(r for r in result["state"]["roads"] if r["id"] == "R04")["weather"]
        self.assertEqual(weather["temperature"]["measured_at"], backend.CLOCK)
        self.assertEqual(weather["snow_depth"]["measured_at"], backend.MEASURED)
        status, repeated = self.request("/api/import", {"kind": "observations", "records": [row]})
        self.assertEqual(repeated["skipped"], 1)
        status, error = self.request("/api/import", {"kind": "vehicles", "records": [{"id": "AV01", "battery": 5}, {"id": "AV03", "battery": -1}]})
        self.assertEqual(status, 400)
        _, state = self.request()
        self.assertEqual(state["vehicles"][0]["battery"], 82)

    def test_export_snapshot_and_sqlite_persistence(self):
        _, state = self.request()
        sid = state["history"][0]["id"]
        self.request("/api/scenario", {"step": "obstacle"})
        _, snapshot = self.request("/api/history/" + sid)
        self.assertEqual(snapshot["stats"]["blocked_roads"], 0)
        _, exported = self.request("/api/export")
        self.assertEqual(exported["stats"]["blocked_roads"], 1)
        other = backend.Store(self.temp.name)
        self.assertEqual(other.get()["stats"]["blocked_roads"], 1)
        other.close()

    def test_expired_and_stale_plan_cannot_dispatch(self):
        _, plan = self.request("/api/plan", {})
        self.request("/api/scenario", {"step": "obstacle"})
        status, error = self.request("/api/dispatch", {"plan_id": plan["plan"]["id"]})
        self.assertEqual(status, 409)
        self.assertEqual(error["code"], "stale_plan")
        self.request("/api/advance", {"seconds": 1800})
        _, planned = self.request("/api/plan", {})
        self.assertEqual(planned["plan"]["status"], "infeasible")

    def test_host_origin_and_paths_are_confined(self):
        status, _ = self.request("/api/plan", {}, {"Origin": "https://malicious.invalid"})
        self.assertEqual(status, 403)
        status, _ = self.request("/api/state", headers={"Host": "malicious.invalid"})
        self.assertEqual(status, 403)
        status, _ = self.request("/uploads/../alpineops.sqlite3")
        self.assertEqual(status, 404)

    def test_detection_bbox_validation(self):
        valid = dict(id="DET-X", image_id="IMG-DEMO-01", category="锥桶", confidence=.92, bbox=[10, 10, 20, 20])
        status, _ = self.request("/api/import", {"kind": "detections", "records": [valid]})
        self.assertEqual(status, 200)
        valid.update(id="DET-BAD", bbox=[950, 530, 80, 60])
        status, _ = self.request("/api/import", {"kind": "detections", "records": [valid]})
        self.assertEqual(status, 400)

    def test_condition_rules_and_old_observation_cannot_overwrite(self):
        current = dict(id="OBS-NOW", road_id="R04", field="visibility", value=100,
                       measured_at=backend.CLOCK, source="test")
        _, imported = self.request("/api/import", {"kind": "observations", "records": [current]})
        road = next(r for r in imported["state"]["roads"] if r["id"] == "R04")
        self.assertEqual(road["status"], "blocked")
        older = dict(current, id="OBS-OLD", value=2000, measured_at=backend.MEASURED)
        _, imported = self.request("/api/import", {"kind": "observations", "records": [older]})
        road = next(r for r in imported["state"]["roads"] if r["id"] == "R04")
        self.assertEqual(road["weather"]["visibility"]["value"], 100)
        self.assertFalse(imported["state"]["observations"][-1]["applied"])
        _, advanced = self.request("/api/advance", {"seconds": 1000})
        road = next(r for r in advanced["state"]["roads"] if r["id"] == "R04")
        self.assertEqual(road["status"], "unknown")

    def test_gps_change_invalidates_existing_plan(self):
        _, planned = self.request("/api/plan", {})
        self.request("/api/import", {"kind": "vehicles", "records": [{"id": "AV01", "progress": .8}]})
        status, error = self.request("/api/dispatch", {"plan_id": planned["plan"]["id"]})
        self.assertEqual(status, 409)
        self.assertEqual(error["code"], "stale_plan")

    def test_malformed_vehicle_fields_never_persist(self):
        for field, value in [("route", "DEP → KNS"), ("route", ["NO-SUCH-NODE"]),
                             ("order_ids", "O01"), ("order_ids", [123]), ("name", {}),
                             ("name", "  "), ("direction", "north"), ("node_id", []), ("road_id", {})]:
            with self.subTest(field=field, value=value):
                status, error = self.request("/api/import", {"kind": "vehicles", "records": [{"id": "AV01", "battery": 10, field: value}]})
                self.assertEqual(status, 400)
                self.assertEqual(error["code"], "invalid_input")
                _, state = self.request()
                self.assertEqual(state["vehicles"][0]["battery"], 82)
                self.assertIsInstance(state["vehicles"][0]["route"], list)
        # Plain text is accepted; the UI escapes it before display.
        name = '<b>local imported name</b>'
        status, result = self.request("/api/import", {"kind": "vehicles", "records": [{"id": " AV01 ", "name": name}]})
        self.assertEqual(status, 200)
        self.assertEqual(result["state"]["vehicles"][0]["id"], "AV01")
        self.assertEqual(result["state"]["vehicles"][0]["name"], name)

    def test_repeated_demo_reopens_obstacle_with_new_event(self):
        for cycle in range(2):
            _, closed = self.request("/api/scenario", {"step": "obstacle"})
            self.assertEqual(closed["state"]["stats"]["blocked_roads"], 1)
            self.assertEqual(closed["state"]["stats"]["open_events"], 1)
            self.request("/api/plan", {})
            _, cleared = self.request("/api/scenario", {"step": "restore"})
            self.assertEqual(cleared["state"]["stats"]["blocked_roads"], 0)
            self.assertEqual(cleared["state"]["stats"]["open_events"], 0)
        self.assertEqual(len(cleared["state"]["events"]), 4)


if __name__ == "__main__": unittest.main()
