"""Validated GPS/file telemetry intake and geometry helpers. Standard library only.

Coordinates are WGS84 longitude/latitude. Matching is a local planar nearest-road
estimate for the small operating area, not a navigation or localization system.
"""
from __future__ import annotations

import copy
import datetime as dt
import math

EARTH_RADIUS = 6371008.8
HISTORY_LIMIT = 5000


class TelemetryError(ValueError):
    def __init__(self, message, code="invalid_telemetry", errors=None):
        super().__init__(message)
        self.code = code
        self.errors = errors or []


def _stamp(value):
    if not isinstance(value, str):
        raise TelemetryError("measured_at 必须为带时区的 ISO 8601 时间")
    try:
        parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise TelemetryError("measured_at 无法识别") from exc
    if parsed.tzinfo is None:
        raise TelemetryError("measured_at 必须含 +08:00 或 Z 等时区")
    return parsed


def _number(value, label, minimum, maximum):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise TelemetryError(label + "必须为有限数值")
    if value < minimum or value > maximum:
        raise TelemetryError(label + "超出允许范围")
    return float(value)


def _text(value, label, limit=120):
    if not isinstance(value, str) or not value.strip() or len(value) > limit or any(ord(c) < 32 for c in value):
        raise TelemetryError(label + "必须为非空文本，且不能包含控制字符")
    return value.strip()


def _bounds(state):
    info = state.get("map") or state.get("meta", {}).get("map") or {}
    bounds = info.get("bounds")
    if isinstance(bounds, dict) and all(isinstance(bounds.get(k), (int, float)) for k in ("west", "south", "east", "north")):
        if bounds["east"] > bounds["west"] and bounds["north"] > bounds["south"]:
            return bounds
    return None


def project_point(state, lon, lat):
    """Map WGS84 to the shared SVG canvas; fallback fits legacy node axes."""
    bounds = _bounds(state)
    if bounds:
        return ((lon - bounds["west"]) / (bounds["east"] - bounds["west"]) * 1000,
                (bounds["north"] - lat) / (bounds["north"] - bounds["south"]) * 700)
    nodes = state.get("nodes", [])
    result = []
    for key, axis, default in (("lon", "x", 500), ("lat", "y", 350)):
        pairs = [(n.get(key), n.get(axis)) for n in nodes if isinstance(n.get(key), (int, float)) and isinstance(n.get(axis), (int, float))]
        if len(pairs) < 2:
            result.append(default)
            continue
        avg_a = sum(a for a, _ in pairs) / len(pairs)
        avg_b = sum(b for _, b in pairs) / len(pairs)
        denom = sum((a - avg_a) ** 2 for a, _ in pairs)
        slope = sum((a - avg_a) * (b - avg_b) for a, b in pairs) / denom if denom else 0
        result.append(avg_b + slope * ((lon if key == "lon" else lat) - avg_a))
    return tuple(result)


def road_coordinates(state, road):
    coordinates = road.get("coordinates")
    if isinstance(coordinates, list) and len(coordinates) >= 2:
        if all(isinstance(p, (list, tuple)) and len(p) >= 2 and all(isinstance(a, (int, float)) and math.isfinite(a) for a in p[:2]) for p in coordinates):
            return [[float(p[0]), float(p[1])] for p in coordinates]
    nodes = {n["id"]: n for n in state.get("nodes", [])}
    start, end = nodes.get(road.get("from")), nodes.get(road.get("to"))
    if start and end:
        return [[start["lon"], start["lat"]], [end["lon"], end["lat"]]]
    return []


def _local_xy(lon, lat, ref_lon, ref_lat):
    return (math.radians(lon - ref_lon) * EARTH_RADIUS * math.cos(math.radians(ref_lat)),
            math.radians(lat - ref_lat) * EARTH_RADIUS)


def _segment_length(a, b):
    x = math.radians(b[0] - a[0]) * EARTH_RADIUS * math.cos(math.radians((a[1] + b[1]) / 2))
    y = math.radians(b[1] - a[1]) * EARTH_RADIUS
    return math.hypot(x, y)


def _bearing(a, b):
    x = math.radians(b[0] - a[0]) * EARTH_RADIUS * math.cos(math.radians((a[1] + b[1]) / 2))
    y = math.radians(b[1] - a[1]) * EARTH_RADIUS
    return math.degrees(math.atan2(x, y)) % 360


def _heading_difference(a, b):
    return abs((a - b + 180) % 360 - 180)


def position_on_road(state, road, progress, direction="forward"):
    """Interpolate lengthwise along a polyline; progress follows vehicle direction."""
    q = min(1.0, max(0.0, float(progress)))
    if direction == "reverse":
        q = 1 - q
    nodes = {n["id"]: n for n in state.get("nodes", [])}
    a, b = nodes.get(road.get("from")), nodes.get(road.get("to"))
    # Preserve exact legacy demonstration coordinates and old midpoint behavior.
    if not road.get("coordinates") and a and b:
        return {axis: round(a[axis] + q * (b[axis] - a[axis]), 6) for axis in ("lon", "lat", "x", "y")}
    coordinates = road_coordinates(state, road)
    if not coordinates:
        raise TelemetryError("路段缺少可用坐标")
    lengths = [_segment_length(coordinates[i], coordinates[i + 1]) for i in range(len(coordinates) - 1)]
    total = sum(lengths)
    target, travelled = total * q, 0.0
    lon, lat = coordinates[-1]
    for i, length in enumerate(lengths):
        if target <= travelled + length or i == len(lengths) - 1:
            fraction = min(1.0, max(0.0, (target - travelled) / length)) if length else 0
            lon = coordinates[i][0] + fraction * (coordinates[i + 1][0] - coordinates[i][0])
            lat = coordinates[i][1] + fraction * (coordinates[i + 1][1] - coordinates[i][1])
            break
        travelled += length
    x, y = project_point(state, lon, lat)
    return {"lon": round(lon, 8), "lat": round(lat, 8), "x": round(x, 4), "y": round(y, 4)}


def map_match(state, lon, lat, heading=None, max_distance_m=100):
    """Return nearest compatible road segment or None. No road position is invented."""
    best = None
    for road in state.get("roads", []):
        coordinates = road_coordinates(state, road)
        if len(coordinates) < 2:
            continue
        lengths = [_segment_length(coordinates[i], coordinates[i + 1]) for i in range(len(coordinates) - 1)]
        total, travelled = sum(lengths), 0.0
        if total <= 0:
            continue
        for i, length in enumerate(lengths):
            a, b = coordinates[i], coordinates[i + 1]
            ax, ay = _local_xy(a[0], a[1], lon, lat)
            bx, by = _local_xy(b[0], b[1], lon, lat)
            dx, dy = bx - ax, by - ay
            denom = dx * dx + dy * dy
            t = min(1.0, max(0.0, -(ax * dx + ay * dy) / denom)) if denom else 0
            distance = math.hypot(ax + t * dx, ay + t * dy)
            direction = "forward"
            bearing = _bearing(a, b)
            if heading is not None:
                difference = _heading_difference(heading, bearing)
                if road.get("directed", False) and difference > 100:
                    travelled += length
                    continue
                if not road.get("directed", False) and difference > 90:
                    direction = "reverse"
            if distance <= max_distance_m and (best is None or distance < best["distance_m"]):
                base_progress = (travelled + t * length) / total
                progress = 1 - base_progress if direction == "reverse" else base_progress
                best = {"road_id": road["id"], "progress": round(progress, 8), "direction": direction,
                        "distance_m": distance, "segment_index": i,
                        "lon": a[0] + t * (b[0] - a[0]), "lat": a[1] + t * (b[1] - a[1])}
            travelled += length
    if best:
        best["distance_m"] = round(best["distance_m"], 2)
        selected = next(r for r in state.get("roads", []) if r["id"] == best["road_id"])
        position = position_on_road(state, selected, best["progress"], best["direction"])
        best["x"], best["y"] = position["x"], position["y"]
    return best


def _validate_record(record, clock):
    if not isinstance(record, dict):
        raise TelemetryError("每条轨迹记录必须为对象")
    allowed = {"id", "vehicle_id", "lon", "lat", "measured_at", "source", "speed_kmh", "heading", "accuracy_m", "battery"}
    if set(record) - allowed:
        raise TelemetryError("轨迹包含不支持字段：" + "、".join(sorted(set(record) - allowed)))
    out = {"id": _text(record.get("id"), "id"), "vehicle_id": _text(record.get("vehicle_id"), "vehicle_id"),
           "lon": _number(record.get("lon"), "lon", -180, 180), "lat": _number(record.get("lat"), "lat", -90, 90),
           "source": _text(record.get("source"), "source", 200), "measured_at": record.get("measured_at")}
    measured = _stamp(out["measured_at"])
    if (measured - clock).total_seconds() > 300:
        raise TelemetryError("采集时间超过当前运行时钟 5 分钟；请检查时区或切换实时模式")
    for field, lower, upper in (("speed_kmh", 0, 200), ("heading", 0, 360), ("accuracy_m", 0, 10000), ("battery", 0, 100)):
        if field in record and record[field] not in (None, ""):
            out[field] = _number(record[field], field, lower, upper)
    if out.get("heading") == 360:
        out["heading"] = 0
    return out


def normalize_records(state, body, apply=True):
    """Validate entire batch, then record history and apply only newest poses atomically."""
    if not isinstance(body, dict):
        raise TelemetryError("轨迹请求必须为 JSON 对象")
    records = body.get("records")
    if not isinstance(records, list) or not 1 <= len(records) <= HISTORY_LIMIT:
        raise TelemetryError("records 必须包含 1–5000 条轨迹记录")
    threshold = _number(body.get("max_match_distance_m", 100), "max_match_distance_m", 5, 500)
    clock = _stamp(state.get("meta", {}).get("clock"))
    normalized, errors = [], []
    for index, row in enumerate(records, 1):
        try:
            normalized.append(_validate_record(row, clock))
        except TelemetryError as exc:
            errors.append({"row": index, "error": str(exc)})
    if errors:
        raise TelemetryError("；".join(f"第 {e['row']} 行：{e['error']}" for e in errors[:20]), errors=errors)
    working = copy.deepcopy(state)
    history = working.setdefault("telemetry", [])
    existing = {r["id"] for r in history}
    vehicles = {v["id"]: v for v in working.setdefault("vehicles", [])}
    imported, skipped, ignored = 0, 0, 0
    preview, warnings = [], []
    for row in normalized:
        if row["id"] in existing:
            skipped += 1
            continue
        existing.add(row["id"])
        measured = _stamp(row["measured_at"])
        match = map_match(working, row["lon"], row["lat"], row.get("heading"), threshold)
        row["received_at"] = state["meta"]["clock"]
        row["match_status"] = "matched" if match else "unmatched"
        row["matched_road_id"] = match["road_id"] if match else None
        row["match_distance_m"] = match["distance_m"] if match else None
        row["progress"] = match["progress"] if match else None
        row["direction"] = match["direction"] if match else None
        previous = vehicles.get(row["vehicle_id"])
        previous_time = previous.get("measured_at") if previous else None
        if previous_time is None and previous and previous.get("positioning") == "gps":
            previous_time = previous.get("updated_at")
        newer = previous_time is None or measured > _stamp(previous_time)
        row["applied"] = newer
        if not newer:
            ignored += 1
            row["reason"] = "历史或同一采集时刻记录，未覆盖车辆最新位置"
        else:
            if previous is None:
                previous = {"id": row["vehicle_id"], "name": row["vehicle_id"], "battery": 0, "battery_known": False,
                            "capacity_kg": 80, "capability_known": False, "load_kg": 0, "order_ids": [], "route": [],
                            "online": True, "status": "idle", "progress": 0, "speed_kmh": 0}
                working["vehicles"].append(previous)
                vehicles[previous["id"]] = previous
            previous.update(positioning="gps", position_source="gps", source=row["source"],
                            gps_lon=row["lon"], gps_lat=row["lat"], measured_at=row["measured_at"],
                            received_at=row["received_at"], updated_at=row["measured_at"],
                            position_accuracy_m=row.get("accuracy_m"), match_distance_m=row["match_distance_m"],
                            match_status=row["match_status"], heading=row.get("heading"), node_id=None,
                            road_id=match["road_id"] if match else None, segment_id=match["road_id"] if match else None,
                            progress=match["progress"] if match else 0,
                            direction=match["direction"] if match else "forward")
            if "speed_kmh" in row:
                previous["speed_kmh"] = row["speed_kmh"]
                previous["reported_speed_kmh"] = row["speed_kmh"]
            if "battery" in row:
                previous.update(battery=row["battery"], battery_known=True)
            previous["status"] = "driving" if match and previous.get("speed_kmh", 0) > 0 else "idle" if match else "hold"
            if not match:
                previous["route"] = []
                row["reason"] = f"距现有路网超过 {threshold:g} m 或方向不匹配，保留原始定位，等待核验"
                previous["position_warning"] = row["reason"]
                warnings.append(row["vehicle_id"] + "：" + row["reason"])
            else:
                previous.pop("position_warning", None)
        raw_x, raw_y = project_point(working, row["lon"], row["lat"])
        row["raw_x"], row["raw_y"] = round(raw_x, 4), round(raw_y, 4)
        row["x"], row["y"] = (match["x"], match["y"]) if match else (row["raw_x"], row["raw_y"])
        if match:
            row["matched_x"], row["matched_y"] = match["x"], match["y"]
        history.append(row)
        preview.append(copy.deepcopy(row))
        imported += 1
    working["telemetry"] = history[-HISTORY_LIMIT:]
    refresh_positions(working)
    refresh_status(working)
    if imported:
        source = next((s for s in working.setdefault("sources", []) if s.get("id") == "gps"), None)
        if source is None:
            source = {"id": "gps", "name": "GPS / 北斗轨迹", "type": "position"}
            working["sources"].append(source)
        source.update(status="imported", updated_at=state["meta"]["clock"], description="本地轨迹数据已接入；未连接远程设备服务")
    if apply:
        state["vehicles"] = working["vehicles"]
        state["telemetry"] = working["telemetry"]
        state["sources"] = working.get("sources", [])
    return {"imported": imported, "skipped": skipped, "ignored": ignored, "records": preview,
            "warnings": warnings, "preview": not apply}


def refresh_positions(state):
    nodes = {n["id"]: n for n in state.get("nodes", [])}
    roads = {r["id"]: r for r in state.get("roads", [])}
    for vehicle in state.get("vehicles", []):
        vehicle["segment_id"] = vehicle.get("road_id")
        vehicle["speed"] = vehicle.get("speed_kmh", 0)
        road = roads.get(vehicle.get("road_id"))
        if road:
            vehicle.update(position_on_road(state, road, vehicle.get("progress", 0), vehicle.get("direction", "forward")))
        elif vehicle.get("positioning") == "gps" and vehicle.get("gps_lon") is not None:
            lon, lat = vehicle["gps_lon"], vehicle["gps_lat"]
            x, y = project_point(state, lon, lat)
            vehicle.update(lon=lon, lat=lat, x=round(x, 4), y=round(y, 4))
        elif vehicle.get("node_id") in nodes:
            node = nodes[vehicle["node_id"]]
            vehicle.update({axis: node[axis] for axis in ("lon", "lat", "x", "y")})


def refresh_status(state):
    clock = _stamp(state.get("meta", {}).get("clock"))
    for vehicle in state.get("vehicles", []):
        if vehicle.get("positioning") != "gps" or not vehicle.get("measured_at"):
            continue
        age = (clock - _stamp(vehicle["measured_at"])).total_seconds()
        vehicle["telemetry_age_seconds"] = round(age, 1)
        vehicle["position_stale"] = age < 0 or age > 30
        vehicle["online"] = 0 <= age <= 120
        if not vehicle["online"]:
            vehicle["status"] = "offline"
        elif vehicle.get("match_status") == "unmatched":
            vehicle["status"] = "hold"
        elif vehicle["position_stale"] and vehicle.get("status") != "hold":
            vehicle["status"] = "idle"


ingest = normalize_records


def freshen_telemetry(state):
    refresh_positions(state)
    refresh_status(state)
