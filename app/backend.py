"""AlpineOps offline demonstration API. Standard library; no external services."""
from __future__ import annotations

import base64
import copy
import datetime as dt
import heapq
import hashlib
import json
import math
import mimetypes
import os
from pathlib import Path
import re
import shutil
import sqlite3
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit
import uuid
import io
import zipfile
import sys
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0,str(Path(__file__).resolve().parent))
from map_data import MapError, prepare_network, bounds as validate_bounds


CLOCK = "2026-10-20T09:41:00+08:00"
MEASURED = "2026-10-20T09:36:00+08:00"
TZ = dt.timezone(dt.timedelta(hours=8))
RESTORE_MAX_ARCHIVE = 600 * 1024 * 1024
RESTORE_MAX_UNPACKED = 640 * 1024 * 1024
RESTORE_MAX_ENTRIES = 10_000
RESTORE_TTL_SECONDS = 30 * 60


class ApiError(ValueError):
    def __init__(self, message, code="invalid_input", status=400):
        super().__init__(message)
        self.code, self.status = code, status


def uid(prefix):
    return prefix + "-" + uuid.uuid4().hex[:10].upper()


def stamp(value):
    if not isinstance(value, str):
        raise ApiError("时间必须为含时区的 ISO 8601 字符串")
    try:
        parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ApiError("无法识别时间：" + value) from exc
    if parsed.tzinfo is None:
        raise ApiError("时间必须包含时区，例如 +08:00")
    return parsed


def number(value, name, minimum=None, maximum=None):
    if isinstance(value, bool) or not isinstance(value, (float, int)) or not math.isfinite(value):
        raise ApiError(name + "必须为有限数值")
    if minimum is not None and value < minimum or maximum is not None and value > maximum:
        raise ApiError(name + "超出允许范围")
    return value


def text(value, name, required=True, limit=1000):
    if not isinstance(value, str) or required and not value.strip() or len(value) > limit:
        raise ApiError(name + "格式不正确")
    return value.strip()


def sample_state():
    nodes = [
        dict(id="DEP", name="游客中心 · 配送站", x=135, y=540, lon=87.014, lat=48.681, type="depot"),
        dict(id="KNS", name="喀纳斯村", x=405, y=355, lon=87.042, lat=48.705, type="delivery"),
        dict(id="LAKE", name="湖畔驿站", x=770, y=535, lon=87.081, lat=48.682, type="delivery"),
        dict(id="RIDGE", name="观景台", x=650, y=155, lon=87.067, lat=48.731, type="delivery"),
        dict(id="FOREST", name="白桦林驿站", x=310, y=165, lon=87.032, lat=48.729, type="delivery"),
        dict(id="CHARGE", name="东岸补能点", x=875, y=290, lon=87.091, lat=48.714, type="charging"),
    ]
    by = {n["id"]: n for n in nodes}
    definitions = [
        ("R01", "DEP", "KNS", "游客中心—喀纳斯村", 6.8, 2.4),
        ("R02", "DEP", "FOREST", "白桦林环线", 9.2, 4.8),
        ("R03", "KNS", "FOREST", "林间连接道", 5.6, 3.1),
        ("R04", "KNS", "RIDGE", "观景台山道", 7.4, 6.2),
        ("R05", "FOREST", "RIDGE", "北侧绕行道", 6.3, 4.1),
        ("R06", "RIDGE", "CHARGE", "东岸山道", 5.8, 3.6),
        ("R07", "CHARGE", "LAKE", "湖畔东线", 6.5, 1.8),
        ("R08", "KNS", "LAKE", "湖畔配送线", 8.6, 2.2),
        ("R09", "DEP", "LAKE", "南岸景观道", 13.4, 1.5),
    ]
    roads = []
    for i, (rid, a, b, name, length, slope) in enumerate(definitions):
        na, nb = by[a], by[b]
        weather = {}
        for field, value, unit in [("temperature", -2.4, "°C"), ("snow_depth", 1.2, "cm"), ("visibility", 1800, "m")]:
            weather[field] = dict(value=value, unit=unit, measured_at=MEASURED, ttl_seconds=900, source="模拟气象站 WX-01")
        roads.append(dict(id=rid, **{"from": a, "to": b}, name=name, length_km=length,
                          slope=slope, status="passable", operational_status="passable", operational_reason="运行条件满足演示阈值",
                          reason="运行条件满足演示阈值", directed=False,
                          geometry=[[na["x"], na["y"]], [nb["x"], nb["y"]]], weather=weather))
    vehicles = [
        dict(id="AV01", name="湖畔配送车", status="driving", node_id=None, road_id="R08", segment_id="R08", progress=.53,
             direction="forward", battery=82, load_kg=24, capacity_kg=80, speed_kmh=18, speed=18, online=True,
             route=["KNS", "LAKE"], order_ids=["O01", "O02"], updated_at=CLOCK),
        dict(id="AV02", name="山地配送车", status="driving", node_id=None, road_id="R04", segment_id="R04", progress=.46,
             direction="forward", battery=64, load_kg=37, capacity_kg=80, speed_kmh=12, speed=12, online=True,
             route=["KNS", "RIDGE"], order_ids=["O03", "O04", "O05"], updated_at=CLOCK),
        dict(id="AV03", name="机动配送车", status="idle", node_id="DEP", road_id=None, segment_id=None, progress=0,
             direction="forward", battery=91, load_kg=28, capacity_kg=80, speed_kmh=0, speed=0, online=True,
             route=["DEP", "KNS", "RIDGE", "CHARGE"], order_ids=["O06", "O07", "O08"], updated_at=CLOCK),
    ]
    specs = [("O01", "LAKE", 12, "AV01"), ("O02", "LAKE", 12, "AV01"),
             ("O03", "RIDGE", 15, "AV02"), ("O04", "RIDGE", 10, "AV02"),
             ("O05", "RIDGE", 12, "AV02"), ("O06", "RIDGE", 8, "AV03"),
             ("O07", "CHARGE", 11, "AV03"), ("O08", "CHARGE", 9, "AV03")]
    orders = [dict(id=oid, destination=by[n]["name"], node_id=n, weight_kg=w, priority="high" if oid in ("O03", "O06") else "normal",
                   window_start="2026-10-20T09:00:00+08:00", window_end="2026-10-20T12:00:00+08:00", status="loaded", vehicle_id=v)
              for oid, n, w, v in specs]
    return dict(meta=dict(name="山行 ALPINE OPS", mode="simulation", clock=CLOCK, version=1, scenario="normal",
                          coordinate_system="WGS84 / 示意路网", planning_method="固定订单分配 + Dijkstra 最短路演示；非生产调度算法"),
                nodes=nodes, roads=roads, vehicles=vehicles, orders=orders, events=[], observations=[], plans=[],
                images=[dict(id="IMG-DEMO-01", name="观景台山道 · 合成示意帧", url=None, vehicle_id="AV02", road_id="R04", segment_id="R04",
                             captured_at="2026-10-20T09:40:35+08:00", received_at=CLOCK, width=960, height=540, source="simulation")],
                detections=[dict(id="DET-DEMO-01", image_id="IMG-DEMO-01", category="落石", confidence=.94, bbox=[476, 260, 160, 118],
                                 source="模拟识别结果 · 非真实推理", created_at=CLOCK)],
                sources=[dict(id="gps", name="GPS / 北斗", type="position", status="simulation", updated_at=CLOCK, description="3 辆车的模拟定位"),
                         dict(id="weather", name="气象观测", type="weather", status="simulation", updated_at=MEASURED, description="按字段保留采集时刻与 900 秒有效期"),
                         dict(id="vision", name="车端感知", type="image", status="simulation", updated_at=CLOCK, description="合成图像与模拟结构化识别结果"),
                         dict(id="terrain", name="地形与路网", type="map", status="simulation", updated_at=CLOCK, description="离线示意路网；未接入卫星或 DEM 数据")],
                logs=[dict(id=uid("LOG"), time=CLOCK, level="info", message="演示数据已载入：3 辆车、8 个订单、9 条道路")])


def add_log(state, message, level="info"):
    state["logs"].append(dict(id=uid("LOG"), time=state["meta"]["clock"], level=level, message=message))
    state["logs"] = state["logs"][-150:]


def upgrade_state(state):
    """Add metadata without replacing any legacy records or uploaded files."""
    if not state.get('map'):
        ns = state.get('nodes', [])
        if ns:
            lons=[n['lon'] for n in ns];lats=[n['lat'] for n in ns]
            b=dict(west=min(lons)-.002,east=max(lons)+.002,south=min(lats)-.002,north=max(lats)+.002)
        else: b=dict(west=87.0,east=87.1,south=48.67,north=48.74)
        state['map']=dict(id='MAP-LEGACY',name='喀纳斯景区 · 演示路网',version=1,bounds=b,crs='EPSG:4326',source='simulation',background=None)
    state.setdefault('telemetry', [])
    state['meta'].setdefault('mode','simulation')
    state['meta'].setdefault('scenario','normal')
    state['meta']['app_version']='1.3'
    state['meta']['release_version']='1.3.1'
    return state


def freshen(state, realtime=True):
    upgrade_state(state)
    if state.get('snowline'):
        from snowline import sync_state
        sync_state(state)
    if realtime and state['meta'].get('mode') == 'live':
        state['meta']['clock'] = dt.datetime.now(TZ).isoformat()
    now = stamp(state["meta"]["clock"])
    nodes, roads = {n["id"]: n for n in state["nodes"]}, {r["id"]: r for r in state["roads"]}
    expired = 0
    for road in state["roads"]:
        road.setdefault("operational_status", road["status"])
        road.setdefault("operational_reason", road.get("reason", ""))
        for value in road.get("weather", {}).values():
            age = (now - stamp(value["measured_at"])).total_seconds()
            value["age_seconds"] = round(age)
            value["fresh"] = 0 <= age <= value.get("ttl_seconds", 900)
            expired += not value["fresh"]
        weather = road.get("weather", {})
        road["status"], road["reason"] = road["operational_status"], road["operational_reason"]
        if road["operational_status"] == "passable":
            if any(not value["fresh"] for value in weather.values()):
                road.update(status="unknown", reason="气象字段过期或时刻尚未到达，等待新观测")
            elif weather.get("visibility", {}).get("value", 9999) < 200:
                road.update(status="blocked", reason="演示 ODD 阈值：能见度低于 200 m")
            elif weather.get("snow_depth", {}).get("value", 0) > 8:
                road.update(status="blocked", reason="演示 ODD 阈值：雪深超过 8 cm")
        road["evaluation_source"] = "本地演示规则；非真实 ODD 模块"
    for obs in state["observations"]:
        age = (now - stamp(obs["measured_at"])).total_seconds()
        obs["fresh"] = 0 <= age <= obs.get("ttl_seconds", 900)
    try:
        from telemetry import freshen_telemetry
        freshen_telemetry(state)
    except ImportError:
        for v in state["vehicles"]:
            v["segment_id"] = v.get("road_id")
            v["speed"] = v.get("speed_kmh", 0)
            if v.get("road_id") in roads:
                r = roads[v["road_id"]]; a, b = nodes[r["from"]], nodes[r["to"]]
                p = v.get("progress", 0)
                if v.get("direction") == "reverse": p = 1 - p
                for axis in ("x", "y", "lon", "lat"):
                    v[axis] = round(a[axis] + p * (b[axis] - a[axis]), 6)
            elif v.get("node_id") in nodes:
                for axis in ("x", "y", "lon", "lat"): v[axis] = nodes[v["node_id"]][axis]
    for v in state['vehicles']:
        v['data_mode']='gps' if v.get('positioning')=='gps' else 'simulation' if state['map'].get('source')=='simulation' else 'manual'
    state["stats"] = dict(online_vehicles=sum(v.get("online", False) and (state['meta']['mode']!='live' or v.get('positioning')=='gps') for v in state["vehicles"]), total_vehicles=len(state["vehicles"]),
                          active_orders=sum(o["status"] != "delivered" for o in state["orders"]),
                          delivered_orders=sum(o["status"] == "delivered" for o in state["orders"]),
                          open_events=sum(e["status"] == "open" for e in state["events"]),
                          blocked_roads=sum(r["status"] == "blocked" for r in state["roads"]),
                          unknown_roads=sum(r["status"] == "unknown" for r in state["roads"]), expired_fields=expired)
    return state


def road_by(state, rid):
    for road in state["roads"]:
        if road["id"] == rid: return road
    raise ApiError("路段不存在：" + str(rid))


def event_action(state, body):
    rid = body.get("road_id", body.get("segment_id", "R04"))
    road = road_by(state, rid)
    typ = body.get("type", "obstacle")
    eid = body.get("id") or uid("EVT")
    if any(e["id"] == eid for e in state["events"]):
        return dict(skipped=1, imported=0)
    if typ not in ("obstacle", "clearance"):
        raise ApiError("事件类型必须为 obstacle 或 clearance")
    if typ == "clearance" and body.get("confirmed") is not True:
        raise ApiError("道路恢复需要外部清障确认 confirmed:true", "confirmation_required")
    desc = text(body.get("description") or ("车辆上报前方落石，需人工复核" if typ == "obstacle" else "演示：外部清障已确认"), "事件描述")
    if typ == "obstacle":
        road.update(status="blocked", operational_status="blocked", operational_reason=desc, reason=desc)
        for v in state["vehicles"]:
            if v.get("road_id") == rid:
                v.update(status="hold", speed_kmh=0, speed=0)
        title, severity = "道路障碍 · " + road["name"], "critical"
    else:
        road.update(status="passable", operational_status="passable", operational_reason="外部清障确认；道路已恢复", reason="外部清障确认；道路已恢复")
        for e in state["events"]:
            if e.get("road_id") == rid and e["status"] == "open":
                e.update(status="resolved", resolved_at=state["meta"]["clock"])
        for v in state["vehicles"]:
            if v.get("road_id") == rid and v["status"] == "hold":
                v.update(status="idle", speed_kmh=0, speed=0)
        title, severity = "清障确认 · " + road["name"], "info"
    actor = body.get('confirmed_by', body.get('actor', '未署名操作员' if typ == 'clearance' else '未署名来源'))
    actor = text(actor, '操作员', limit=120)
    event = dict(confirmed_by=actor if typ == 'clearance' else None, actor=actor, confirmation_evidence=desc if typ == 'clearance' else None, id=eid, type=typ, title=title, description=desc, severity=severity,
                 status="open" if typ == "obstacle" else "resolved", road_id=rid,
                 vehicle_id=body.get("vehicle_id", "AV02" if rid == "R04" else None), created_at=state["meta"]["clock"],
                 source=body.get("source", "本地模拟上报"), confirmed=typ == "clearance")
    state["events"].insert(0, event)
    add_log(state, title + "；" + desc, "warning" if typ == "obstacle" else "info")
    return dict(event=event)


def _routing_graph(state):
    """Build the usable directed graph from already evaluated road conditions."""
    graph = {n["id"]: [] for n in state["nodes"]}
    for r in state["roads"]:
        if r["status"] != "passable": continue
        # Imported weather must be usable. Stale condition fields never become fresh from images.
        if any(not w.get("fresh", True) for w in r.get("weather", {}).values()): continue
        graph[r["from"]].append((r["to"], r["length_km"], r["id"]))
        if not r.get("directed", False): graph[r["to"]].append((r["from"], r["length_km"], r["id"]))
    return graph


def _shortest_path_in_graph(graph, start, end):
    heap = [(0, start, [start], [])]
    seen = set()
    while heap:
        cost, node, path, rids = heapq.heappop(heap)
        if node == end: return cost, path, rids
        if node in seen: continue
        seen.add(node)
        for nxt, weight, rid in graph.get(node, []):
            if nxt not in seen: heapq.heappush(heap, (cost + weight, nxt, path + [nxt], rids + [rid]))
    return None


def shortest_path(state, start, end):
    return _shortest_path_in_graph(_routing_graph(state), start, end)


def make_plan(state):
    freshen(state)
    if not state['vehicles']: raise ApiError('当前地图尚未添加车辆，请先导入车辆或 GPS 数据')
    graph = _routing_graph(state)
    # Reuse repeated legs only within this plan. A later plan always evaluates
    # conditions again, so road edits and expired weather cannot reuse old paths.
    path_cache = {}
    routes = []
    for v in state["vehicles"]:
        orders = [o for o in state["orders"] if o.get("vehicle_id") == v["id"] and o["status"] != "delivered"]
        route = dict(vehicle_id=v["id"], nodes=[], road_ids=[], stops=[], distance_km=0, eta_minutes=0,
                     status="ready", reason="", order_ids=[o["id"] for o in orders])
        routes.append(route)
        if state['meta'].get('mode')=='live' and v.get('positioning')!='gps':
            route.update(status='hold',reason='该车辆当前只有模拟或手工位置，实时模式需新 GPS 上报')
            continue
        if v.get('battery_known') is False:
            route.update(status="hold", reason="尚未收到车辆电量，等待完整状态上报")
            continue
        if v.get('capability_known') is False:
            route.update(status="hold", reason="尚未确认车辆载重能力，等待能力配置")
            continue
        if v.get('positioning')=='gps' and v.get('position_stale'):
            route.update(status='hold',reason='车辆 GPS 位置已超过 30 秒或时间无效，等待新定位')
            continue
        if not v.get("online", True):
            route.update(status="hold", reason="车辆离线，等待通信恢复")
            continue
        if v.get("load_kg", 0) > v.get("capacity_kg", 80):
            route.update(status="hold", reason="载重超过车辆上限")
            continue
        current = v.get("node_id")
        if v.get("road_id"):
            road = road_by(state, v["road_id"])
            if road["status"] != "passable":
                route.update(status="hold", reason="车辆位于禁行路段中途（进度 %.0f%%），保持原位，等待人工处置" % (v.get("progress", 0) * 100))
                continue
            if any(not w.get("fresh", True) for w in road.get("weather", {}).values()):
                route.update(status="hold", reason="所在路段条件数据已过期，需重新观测")
                continue
            current = road["to"] if v.get("direction") != "reverse" else road["from"]
            route["nodes"] = [road["from"] if current == road["to"] else road["to"], current]
            route["road_ids"] = [road["id"]]
            route["distance_km"] = road["length_km"] * (1 - v.get("progress", 0))
        if not current:
            route.update(status="hold", reason="缺少可用定位，无法规划")
            continue
        if not route["nodes"]: route["nodes"] = [current]
        now = stamp(state["meta"]["clock"])
        targets = list(dict.fromkeys(o["node_id"] for o in orders))
        for target in targets:
            leg = (current, target)
            if leg not in path_cache:
                path_cache[leg] = _shortest_path_in_graph(graph, current, target)
            found = path_cache[leg]
            if found is None:
                route.update(status="hold", reason="当前可用路网无可达路径；需确认道路条件或人工接管")
                break
            distance, path, rids = found
            route["nodes"].extend(path[1:])
            route["road_ids"].extend(rids)
            route["distance_km"] += distance
            current = target
            arrival = now + dt.timedelta(minutes=route["distance_km"] / 18 * 60)
            stop_orders = [o for o in orders if o["node_id"] == target]
            route["stops"].append(dict(node_id=target, order_ids=[o["id"] for o in stop_orders],
                                       distance_km=round(route["distance_km"], 2),
                                       eta_minutes=round(route["distance_km"] / 18 * 60, 1),
                                       arrival_at=arrival.isoformat(),
                                       late_order_ids=[o["id"] for o in stop_orders if arrival > stamp(o["window_end"])]))
        route["distance_km"] = round(route["distance_km"], 2)
        route["eta_minutes"] = round(route["distance_km"] / 18 * 60, 1)
        if route["status"] != "ready":
            continue
        if v.get("battery", 100) - route["distance_km"] * 1.5 < 10:
            route.update(status="hold", reason="演示能耗模型下预计电量低于 10% 储备，需补能或人工分配")
        if route["status"] == "ready" and any(stop["late_order_ids"] for stop in route["stops"]):
            route.update(status="hold", reason="按 18 km/h 演示速度估算将超过订单时间窗，需人工处置")
    ready = sum(r["status"] == "ready" for r in routes)
    plan = dict(id=uid("PLAN"), status="ready" if ready == len(routes) else "partial" if ready else "infeasible",
                solver_status="feasible" if ready else "infeasible", created_at=state["meta"]["clock"], routes=routes,
                summary=f"{ready} 辆车有可用路线，{len(routes)-ready} 辆车待处置；固定订单分配、最短路演示", dispatched_at=None,
                method=state["meta"]["planning_method"], input_signature=planning_signature(state))
    state["plans"].insert(0, plan)
    state["plans"] = state["plans"][:30]
    add_log(state, "生成方案 " + plan["id"] + "：" + plan["summary"])
    return dict(plan=plan)


def planning_signature(state):
    roads=[]
    for r in state['roads']:
        item={k:r.get(k) for k in ('id','from','to','length_km','status','directed','coordinates')}
        item['weather']={field:{k:obs.get(k) for k in ('value','unit','measured_at','ttl_seconds','source')} for field,obs in r.get('weather',{}).items()}
        roads.append(item)
    inputs = {"map": {k:state.get("map",{}).get(k) for k in ("id","version","bounds")}, "roads": roads,
              "vehicles": [{k: v.get(k) for k in ("id", "node_id", "road_id", "progress", "direction", "battery", "load_kg", "capacity_kg", "online",'updated_at','position_stale','positioning','battery_known','capability_known')} for v in state["vehicles"]],
              "orders": state["orders"]}
    return hashlib.sha256(json.dumps(inputs, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def dispatch(state, body):
    if not state["plans"]: raise ApiError("请先生成调度方案", "no_plan", 409)
    pid = body.get("plan_id", state["plans"][0]["id"])
    plan = next((p for p in state["plans"] if p["id"] == pid), None)
    if plan is None: raise ApiError("方案不存在")
    if plan["status"] == "dispatched": return dict(plan=plan, skipped=1)
    if (stamp(state['meta']['clock'])-stamp(plan['created_at'])).total_seconds()>120:raise ApiError('方案已超过 120 秒，请重新计算','stale_plan',409)
    if plan["status"] == "infeasible": raise ApiError("该方案没有可执行路线", "infeasible", 409)
    if plan.get("input_signature") and plan["input_signature"] != planning_signature(state):
        raise ApiError("定位、车辆、订单或道路条件已改变，请重新规划", "stale_plan", 409)
    for r in plan["routes"]:
        if r["status"] != "ready": continue
        if any(road_by(state, rid)["status"] != "passable" for rid in r["road_ids"]):
            raise ApiError("方案路段状态已改变，请重新规划", "stale_plan", 409)
        if any(any(not w["fresh"] for w in road_by(state, rid).get("weather", {}).values()) for rid in r["road_ids"]):
            raise ApiError("方案引用的道路条件已过期，请刷新后重新规划", "stale_plan", 409)
        v = next(v for v in state["vehicles"] if v["id"] == r["vehicle_id"])
        if not v.get("online", True): raise ApiError("车辆已离线，请重新规划", "stale_plan", 409)
        v["route"] = r["nodes"]
        if v.get('positioning')=='gps' or state['meta']['mode']=='live':
            v['dispatch_state']='awaiting_vehicle_ack'
        else:
            v.update(status="driving" if len(r["nodes"]) > 1 else "idle", updated_at=state["meta"]["clock"])
            v["speed_kmh"] = 18 if v["status"] == "driving" else 0
    plan.update(status="dispatched", dispatched_at=state["meta"]["clock"])
    add_log(state, "已保存本地演示方案 " + pid + "（未连接真实车端，无接收回执）")
    return dict(plan=plan)


def import_records(state, body):
    kind = body.get("kind")
    if kind == 'telemetry':
        from telemetry import normalize_records
        return normalize_records(state, body, apply=True)
    if kind not in ("vehicles", "orders", "roads", "observations", "events", "detections"):
        raise ApiError("不支持的数据类型")
    records = body.get("records")
    if not isinstance(records, list) or not records or len(records) > 5000:
        raise ApiError("records 必须为含 1 至 5000 条记录的数组")
    nodes = {n["id"] for n in state["nodes"]}
    vids = {v["id"] for v in state["vehicles"]}
    roads = {r["id"]: r for r in state["roads"]}
    images = {i["id"]: i for i in state["images"]}
    imported, skipped = 0, 0
    existing = {r["id"]: r for r in state[kind]}
    batch_ids = set()
    for raw in records:
        if not isinstance(raw, dict): raise ApiError("每条记录必须为对象")
        row = copy.deepcopy(raw)
        rid = text(row.get("id"), "记录 id", limit=100)
        row["id"] = rid
        if rid in batch_ids: skipped += 1; continue
        batch_ids.add(rid)
        old = existing.get(rid)
        if kind in ("observations", "events", "detections") and old:
            skipped += 1
            continue
        if kind == "vehicles":
            merged = {**(old or {}), **row}
            road_id = merged.get("road_id", merged.get("segment_id"))
            if "segment_id" in row and "road_id" not in row: road_id = row["segment_id"]
            if road_id is not None and (not isinstance(road_id, str) or road_id not in roads):
                raise ApiError("车辆 road_id 必须为空或已有路段编号")
            node_id = merged.get("node_id")
            if node_id is not None and (not isinstance(node_id, str) or node_id not in nodes):
                raise ApiError("车辆 node_id 必须为空或已有节点编号")
            if not road_id and not merged.get("node_id"): raise ApiError("车辆需要 node_id 或 road_id")
            merged["road_id"] = road_id
            for field, lo, hi in [("battery", 0, 100), ("progress", 0, 1), ("speed_kmh", 0, 150), ("load_kg", 0, 10000), ("capacity_kg", 0, 10000)]:
                if field in merged: number(merged[field], field, lo, hi)
            if "online" in merged and not isinstance(merged["online"], bool): raise ApiError("online 必须为布尔值")
            if merged.get("status", "idle") not in ("idle", "driving", "hold", "offline"): raise ApiError("车辆状态无效")
            if merged.get("direction", "forward") not in ("forward", "reverse"):
                raise ApiError("车辆 direction 必须为 forward 或 reverse")
            if "name" in merged: merged["name"] = text(merged["name"], "车辆名称", limit=120)
            if "route" in merged:
                route = merged["route"]
                if not isinstance(route, list) or len(route) > 100 or any(not isinstance(n, str) or n not in nodes for n in route):
                    raise ApiError("车辆 route 必须为至多 100 个已有节点编号的数组")
            if "order_ids" in merged:
                order_ids = merged["order_ids"]
                if not isinstance(order_ids, list) or len(order_ids) > 5000:
                    raise ApiError("车辆 order_ids 必须为订单编号数组")
                merged["order_ids"] = [text(oid, "订单编号", limit=100) for oid in order_ids]
            if "updated_at" in merged: stamp(merged["updated_at"])
            if 'battery' in row: merged['battery_known']=True
            if 'capacity_kg' in row: merged['capability_known']=True
            merged.setdefault("name", rid); merged.setdefault("status", "idle"); merged.setdefault("online", True)
            merged.setdefault("direction", "forward")
            merged.setdefault("route", []); merged.setdefault("order_ids", []); merged.setdefault("battery", 100)
            merged.setdefault("progress", 0); merged.setdefault("speed_kmh", 0); merged.setdefault("load_kg", 0); merged.setdefault("capacity_kg", 80)
            merged["updated_at"] = row.get("updated_at", state["meta"]["clock"])
            if merged["status"] == "offline": merged["online"] = False
            row = merged
        elif kind == "orders":
            row = {**(old or {}), **row}
            if row.get("node_id") not in nodes: raise ApiError("订单配送节点不存在")
            if row.get("vehicle_id") and row["vehicle_id"] not in vids: raise ApiError("订单车辆不存在")
            number(row.get("weight_kg"), "订单重量", 0, 10000)
            for field in ("window_start", "window_end"): stamp(row.get(field))
            if stamp(row["window_start"]) >= stamp(row["window_end"]): raise ApiError("订单时间窗起点必须早于终点")
            row.setdefault("status", "pending"); row.setdefault("priority", "normal")
            if row["status"] not in ("pending", "loaded", "delivered"): raise ApiError("订单状态无效")
            if row["priority"] not in ("normal", "high"): raise ApiError("订单优先级无效")
            row.setdefault("destination", next(n["name"] for n in state["nodes"] if n["id"] == row["node_id"]))
        elif kind == "roads":
            if not old: raise ApiError("第一版仅支持更新已有路段")
            if row.get("status", old["status"]) not in ("passable", "blocked", "unknown"): raise ApiError("道路状态无效")
            allowed = {"id", "status", "reason", "weather"}
            if set(row) - allowed: raise ApiError("路段导入仅支持 id、status、reason、weather")
            if "weather" in row:
                if not isinstance(row["weather"], dict): raise ApiError("weather 必须为对象")
                weather = copy.deepcopy(old.get("weather", {}))
                for field, obs in row["weather"].items():
                    if field not in ("temperature", "snow_depth", "visibility"): raise ApiError("不支持的气象字段")
                    if not isinstance(obs, dict): raise ApiError("气象字段必须为对象")
                    validate_observation({**obs, "road_id": rid, "field": field})
                    weather[field] = {**obs, "ttl_seconds": obs.get("ttl_seconds", 900)}
                row["weather"] = weather
            if "status" in row: row["operational_status"] = row["status"]
            if "reason" in row: row["operational_reason"] = row["reason"]
            row = {**old, **row}
        elif kind == "observations":
            validate_observation(row)
            if row["road_id"] not in roads: raise ApiError("观测对应路段不存在")
            row.setdefault("ttl_seconds", 900); row.setdefault("unit", "")
            old_obs = roads[row["road_id"]].get("weather", {}).get(row["field"])
            if old_obs and stamp(row["measured_at"]) < stamp(old_obs["measured_at"]):
                row["applied"] = False
            else:
                roads[row["road_id"]].setdefault("weather", {})[row["field"]] = {k: row[k] for k in ("value", "unit", "measured_at", "ttl_seconds", "source")}
                row["applied"] = True
        elif kind == "events":
            result = event_action(state, row)
            imported += 0 if result.get("skipped") else 1
            skipped += result.get("skipped", 0)
            continue
        elif kind == "detections":
            if row.get("image_id") not in images: raise ApiError("识别结果必须关联已导入的图像 id")
            text(row.get("category"), "目标类别", limit=100)
            number(row.get("confidence"), "置信度", 0, 1)
            bbox = row.get("bbox")
            if not isinstance(bbox, list) or len(bbox) != 4: raise ApiError("bbox 必须为 [x,y,width,height]")
            for value in bbox: number(value, "bbox", 0)
            if bbox[2] == 0 or bbox[3] == 0: raise ApiError("检测框宽高必须大于零")
            image = images[row["image_id"]]
            if image.get("width") and bbox[0] + bbox[2] > image["width"] or image.get("height") and bbox[1] + bbox[3] > image["height"]:
                raise ApiError("检测框超出图像尺寸")
            row.setdefault("source", "外部结构化识别结果"); row.setdefault("created_at", state["meta"]["clock"])
        if old:
            index = state[kind].index(old)
            state[kind][index] = row
        else: state[kind].append(row)
        existing[rid] = row
        imported += 1
    add_log(state, f"导入 {kind}：接收 {imported} 条，跳过重复 {skipped} 条")
    return dict(imported=imported, skipped=skipped)


def validate_observation(row):
    if not isinstance(row, dict): raise ApiError("观测必须为对象")
    text(row.get("road_id"), "观测路段")
    if row.get("field") not in ("temperature", "snow_depth", "visibility"): raise ApiError("观测 field 必须为 temperature、snow_depth 或 visibility")
    number(row.get("value"), "观测值")
    if row["field"] != "temperature" and row["value"] < 0: raise ApiError("雪深和能见度不能为负值")
    stamp(row.get("measured_at"))
    number(row.get("ttl_seconds", 900), "有效期", 1, 86400)
    text(row.get("source"), "观测来源")


def upload_image(state, body, uploads):
    vehicle = body.get("vehicle_id")
    if vehicle not in {v["id"] for v in state["vehicles"]}: raise ApiError("请选择已有车辆")
    road_id = body.get("road_id", body.get("segment_id"))
    road_by(state, road_id)
    captured = body.get("captured_at")
    stamp(captured)
    name = text(body.get("name", "图像"), "图像名称", limit=240)
    encoded = body.get("base64", "")
    if not isinstance(encoded, str): raise ApiError("图像 base64 格式无效")
    if "," in encoded and encoded.startswith("data:"): encoded = encoded.split(",", 1)[1]
    try: binary = base64.b64decode(encoded, validate=True)
    except (ValueError, base64.binascii.Error) as exc: raise ApiError("无法解码图像") from exc
    if not binary or len(binary) > 12 * 1024 * 1024: raise ApiError("图像必须为 1 字节至 12 MB")
    if binary.startswith(b"\x89PNG\r\n\x1a\n"): ext = ".png"
    elif binary.startswith(b"\xff\xd8\xff"): ext = ".jpg"
    elif len(binary) >= 12 and binary[:4] == b"RIFF" and binary[8:12] == b"WEBP": ext = ".webp"
    else: raise ApiError("仅支持 PNG、JPEG、WebP 图像")
    iid = uid("IMG")
    for field in ("width", "height"):
        if field in body: number(body[field], field, 1, 50000)
    path = uploads / (iid + ext)
    path.write_bytes(binary)
    image = dict(id=iid, name=name, url="/uploads/" + path.name, vehicle_id=vehicle, road_id=road_id, segment_id=road_id,
                 captured_at=captured, received_at=state["meta"]["clock"], width=body.get("width"), height=body.get("height"), source="本地导入")
    state["images"].insert(0, image)
    add_log(state, f"图像 {name} 已接收，关联 {vehicle}/{road_id}；未修改气象采集时间")
    return dict(image=image)


class Store:
    def _recover_interrupted_restore(self):
        """A pending marker means the last process stopped before confirming the swap."""
        marker = self.directory / "restore-in-progress.json"
        if not marker.exists(): return
        try:
            name = json.loads(marker.read_text(encoding="utf-8"))["rollback_name"]
            if not isinstance(name, str) or not re.fullmatch(r"alpineops-pre-restore-[0-9A-Za-z-]+", name):
                raise ValueError("invalid rollback name")
            rollback = self.directory / "backups" / name
            if not rollback.is_dir(): raise ValueError("rollback folder missing")
            displaced = rollback / "interrupted-new-data"
            displaced.mkdir(exist_ok=True)
            for item in ("alpineops.sqlite3", "uploads"):
                old = rollback / item
                current = self.directory / item
                if not old.exists(): continue
                if current.exists(): os.replace(current, displaced / item)
                os.replace(old, current)
            marker.unlink()
        except (OSError, ValueError, KeyError, json.JSONDecodeError) as exc:
            raise RuntimeError("上次恢复中断，自动回滚失败；请检查数据目录中的 restore-in-progress.json 和 backups") from exc

    def __init__(self, directory):
        self.directory = Path(directory).resolve()
        self.directory.mkdir(parents=True, exist_ok=True)
        self._recover_interrupted_restore()
        self.uploads = self.directory / "uploads"
        self.uploads.mkdir(exist_ok=True)
        self.lock = threading.RLock()
        self.restore_sessions = {}
        self.db = sqlite3.connect(self.directory / "alpineops.sqlite3", check_same_thread=False)
        tables={r[0] for r in self.db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if 'state' in tables:
            previous=self.db.execute('SELECT payload FROM state WHERE id=1').fetchone()
            legacy=previous and json.loads(previous[0]).get('meta',{}).get('app_version')!='1.3'
            if legacy:
                backup_dir=self.directory/'backups';backup_dir.mkdir(exist_ok=True)
                backup_path=backup_dir/('alpineops-pre-v1.3-'+dt.datetime.now(TZ).strftime('%Y%m%d-%H%M%S')+'-'+uuid.uuid4().hex[:6]+'.sqlite3')
                target=sqlite3.connect(backup_path)
                try:self.db.backup(target)
                finally:target.close()
        self.db.execute("CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, payload TEXT NOT NULL)")
        self.db.execute("CREATE TABLE IF NOT EXISTS snapshots (id TEXT PRIMARY KEY, time TEXT NOT NULL, label TEXT NOT NULL, scenario TEXT NOT NULL, payload TEXT NOT NULL)")
        if 'map_id' not in {r[1] for r in self.db.execute('PRAGMA table_info(snapshots)')}:
            self.db.execute("ALTER TABLE snapshots ADD COLUMN map_id TEXT DEFAULT 'MAP-LEGACY'")
        self.db.execute("CREATE TABLE IF NOT EXISTS map_workspaces (map_id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL)")
        if self.db.execute("SELECT 1 FROM state WHERE id=1").fetchone() is None:
            self.save(sample_state(), "初始演示数据")
        else:
            legacy = upgrade_state(json.loads(self.db.execute('SELECT payload FROM state WHERE id=1').fetchone()[0]))
            payload=json.dumps(legacy,ensure_ascii=False,allow_nan=False)
            self.db.execute('UPDATE state SET payload=? WHERE id=1',(payload,))
            self.db.execute('INSERT OR REPLACE INTO map_workspaces(map_id,payload,updated_at) VALUES(?,?,?)',(legacy['map']['id'],payload,legacy['meta']['clock']))
            self.db.commit()

    def history(self, map_id=None):
        if map_id is None:
            raw=self.db.execute('SELECT payload FROM state WHERE id=1').fetchone()
            map_id=upgrade_state(json.loads(raw[0]))['map']['id'] if raw else 'MAP-LEGACY'
        rows = self.db.execute("SELECT id,time,label,scenario FROM snapshots WHERE map_id=? ORDER BY rowid DESC LIMIT 80",(map_id,)).fetchall()
        return [dict(zip(("id", "time", "label", "scenario"), r)) for r in rows]

    def get(self):
        with self.lock:
            state = json.loads(self.db.execute("SELECT payload FROM state WHERE id=1").fetchone()[0])
            state["history"] = self.history()
            return freshen(state)

    def save(self, state, label):
        state = freshen(copy.deepcopy(state))
        state.pop("history", None)
        payload = json.dumps(state, ensure_ascii=False, allow_nan=False)
        self.db.execute("INSERT OR REPLACE INTO state(id,payload) VALUES(1,?)", (payload,))
        map_id=state['map']['id']
        self.db.execute("INSERT OR REPLACE INTO map_workspaces(map_id,payload,updated_at) VALUES(?,?,?)",(map_id,payload,state['meta']['clock']))
        self.db.execute("INSERT INTO snapshots(id,time,label,scenario,payload,map_id) VALUES(?,?,?,?,?,?)",
                        (uid("SNAP"), state["meta"]["clock"], label, state["meta"]["scenario"], payload,map_id))
        self.db.execute("DELETE FROM snapshots WHERE map_id=? AND rowid NOT IN (SELECT rowid FROM snapshots WHERE map_id=? ORDER BY rowid DESC LIMIT 80)",(map_id,map_id))
        self.db.commit()

    def snapshot(self, sid):
        with self.lock:
            row = self.db.execute("SELECT payload FROM snapshots WHERE id=?", (sid,)).fetchone()
            if not row: raise ApiError("回放快照不存在", "not_found", 404)
            state = freshen(json.loads(row[0]),realtime=False)
            state["history"] = self.history(state['map']['id'])
            return state

    def maps(self):
        with self.lock:
            active=self.get()['map']['id'];items=[]
            for mid,payload,updated in self.db.execute('SELECT map_id,payload,updated_at FROM map_workspaces ORDER BY rowid DESC'):
                s=upgrade_state(json.loads(payload));m=s['map']
                items.append(dict(id=mid,name=m['name'],version=m['version'],active=mid==active,node_count=len(s['nodes']),road_count=len(s['roads']),vehicle_count=len(s['vehicles']),bounds=m['bounds'],background=m.get('background'),source=m.get('source'),updated_at=updated))
            return dict(maps=items,active_map_id=active)

    def preview_map(self, endpoint, body):
        if endpoint=='/api/maps/raster/preview':
            from raster_maps import prepare_raster
            from PIL import Image
            result=prepare_raster(body)
            meta=copy.deepcopy(result['metadata'])
            with Image.open(io.BytesIO(result['png_bytes'])) as thumbnail:
                thumbnail.thumbnail((768, 768), Image.Resampling.LANCZOS)
                output=io.BytesIO();thumbnail.save(output,'PNG',optimize=True)
            meta['thumbnail']='data:image/png;base64,'+base64.b64encode(output.getvalue()).decode('ascii')
            return dict(ok=True,preview=meta)
        network=prepare_network(body)
        return dict(ok=True,preview=network)

    def new_map_state(self, prior, metadata, graph=None):
        s=sample_state();s['meta'].update(clock=prior['meta']['clock'],mode=prior['meta']['mode'],scenario='custom_map')
        s['map']=metadata
        for key in ('nodes','roads','vehicles','orders','events','observations','images','detections','plans','logs','telemetry'): s[key]=[]
        if graph:s['nodes'],s['roads']=graph['nodes'],graph['roads']
        s['sources']=[dict(id='map',name='本地地图与路网',type='map',status='local',updated_at=s['meta']['clock'],description='用户导入本地地图；通行状态需人工核验'),dict(id='gps',name='GPS / 北斗',type='position',status='not_connected',updated_at=None,description='等待定位记录接入；未连接真实终端')]
        add_log(s,'已创建独立地图工作空间；原地图与业务数据已保留')
        return freshen(s)

    def edit_map(self, state, body):
        expected=body.get('expected_version')
        if expected!=state['map']['version'] or isinstance(expected,bool):raise ApiError('地图版本已变化，请刷新后重新编辑','stale_map',409)
        graph=prepare_network(dict(format='network',data=body),extent=state['map']['bounds'],existing=state,allow_empty=True)
        nodes={n['id'] for n in graph['nodes']};roads={r['id']:r for r in graph['roads']}
        old_nodes={n['id']:n for n in state['nodes']}
        old_roads={r['id']:r for r in state['roads']}
        def road_geometry_changed(old, new):
            if old['from']!=new['from'] or old['to']!=new['to']:return True
            coordinates=old.get('coordinates')
            if not coordinates:
                a,b=old_nodes[old['from']],old_nodes[old['to']]
                coordinates=[[a['lon'],a['lat']],[b['lon'],b['lat']]]
            changed=new['coordinates']
            return len(coordinates)!=len(changed) or any(abs(a[i]-b[i])>1e-9 for a,b in zip(coordinates,changed) for i in (0,1))
        changed_roads={rid for rid,road in roads.items() if rid in old_roads and road_geometry_changed(old_roads[rid],road)}
        for v in state['vehicles']:
            if v.get('node_id') and v['node_id'] not in nodes:raise ApiError('不能删除车辆所在节点：'+v['node_id'])
            if v.get('road_id') and v['road_id'] not in roads:raise ApiError('不能删除车辆所在路段：'+v['road_id'])
            if v.get('road_id') in changed_roads:raise ApiError('车辆位于路段中，不能修改其几何：'+v['road_id'])
            if v.get('node_id') in old_nodes:
                old,new=old_nodes[v['node_id']],next(n for n in graph['nodes'] if n['id']==v['node_id'])
                if abs(old['lon']-new['lon'])>1e-9 or abs(old['lat']-new['lat'])>1e-9:
                    raise ApiError('车辆位于节点，不能移动该节点：'+v['node_id'])
            if any(n not in nodes for n in v.get('route',[])):raise ApiError('不能删除车辆路线引用的节点')
        if any(o['node_id'] not in nodes for o in state['orders']):raise ApiError('不能删除配送任务引用的节点')
        for im in state['images']:
            if im.get('road_id') and im['road_id'] not in roads:raise ApiError('不能删除图像记录引用的道路')
        if any(e.get('road_id') and e['road_id'] not in roads for e in state['events']):raise ApiError('不能删除事件记录引用的道路')
        if any(o.get('road_id') and o['road_id'] not in roads for o in state['observations']):raise ApiError('不能删除观测记录引用的道路')
        for rid in changed_roads:
            roads[rid].update(status='unknown',operational_status='unknown',reason='道路几何已变更，待重新核验通行状态',
                              operational_reason='道路几何已变更，待重新核验通行状态',weather={})
        if changed_roads:graph['warnings'].append('修改几何的路段已清除旧气象与通行结论，请重新核验')
        state['nodes'],state['roads']=graph['nodes'],graph['roads'];state['map']['version']+=1
        for plan in state['plans']:
            if plan['status']!='dispatched':plan['invalidated_reason']='地图已编辑，请重新规划'
        add_log(state,'地图标注已保存；路网版本 '+str(state['map']['version']))
        return dict(map=state['map'],warnings=graph['warnings'])

    def backup(self):
        with self.lock:
            files=[p for p in self.uploads.iterdir() if p.is_file()]
            if sum(p.stat().st_size for p in files)>512*1024*1024:raise ApiError('附件超过 512 MB，请关闭 App 后直接复制整个数据目录备份')
            memory=sqlite3.connect(':memory:')
            try:self.db.backup(memory);database=memory.serialize()
            finally:memory.close()
            result=io.BytesIO()
            with zipfile.ZipFile(result,'w',zipfile.ZIP_DEFLATED) as z:
                z.writestr('AlpineOps-backup/alpineops.sqlite3',database)
                z.writestr('AlpineOps-backup/README.txt','完整备份包括 SQLite（所有地图工作空间和历史）及上传图像、原始底图。恢复前关闭 App，并先保留当前数据目录副本。不要覆盖仍在运行的数据库。'.encode('utf-8'))
                for path in files:z.write(path,'AlpineOps-backup/uploads/'+path.name)
            return result.getvalue()

    def _restore_baseline(self):
        current = self.db.execute('SELECT payload FROM state WHERE id=1').fetchone()
        count = self.db.execute('SELECT COUNT(*) FROM snapshots').fetchone()[0]
        return hashlib.sha256((current[0] + '\n' + str(count)).encode('utf-8')).hexdigest()

    def _inspect_restore_database(self, db_path, uploads_dir):
        try:
            connection = sqlite3.connect(db_path)
            connection.execute('PRAGMA query_only=ON')
            if connection.execute('PRAGMA integrity_check').fetchone() != ('ok',):
                raise ApiError('备份数据库完整性检查未通过')
            tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if not {'state', 'snapshots', 'map_workspaces'} <= tables:
                raise ApiError('备份数据库缺少工作区或历史表')
            for table, required in {'state': {'id', 'payload'},
                                    'snapshots': {'id', 'time', 'label', 'scenario', 'payload', 'map_id'},
                                    'map_workspaces': {'map_id', 'payload', 'updated_at'}}.items():
                columns = {row[1] for row in connection.execute(f'PRAGMA table_info({table})')}
                if not required <= columns: raise ApiError('备份数据库表结构不完整：' + table)
            if connection.execute("SELECT COUNT(*) FROM sqlite_master WHERE type IN ('trigger','view')").fetchone()[0]:
                raise ApiError('备份数据库包含不支持的触发器或视图')
            raw = connection.execute('SELECT payload FROM state WHERE id=1').fetchone()
            if not raw: raise ApiError('备份数据库缺少当前状态')
            active = json.loads(raw[0])
            if not isinstance(active, dict) or not isinstance(active.get('meta'), dict):
                raise ApiError('备份当前状态格式无效')
            version = active['meta'].get('app_version')
            if not isinstance(version, str) or not re.fullmatch(r'\d+\.\d+(?:\.\d+)?', version):
                raise ApiError('备份缺少可识别的应用版本，请使用受支持版本导出的完整备份')
            version_parts = tuple(int(part) for part in version.split('.'))
            if version_parts + (0,) * (3-len(version_parts)) > (1, 3, 0):
                raise ApiError('备份来自更新版本的山行，请先升级应用后再恢复')
            upload_names = {p.name for p in uploads_dir.iterdir() if p.is_file()}
            def check_payload(payload):
                if not isinstance(payload, dict): raise ApiError('备份工作区状态格式无效')
                if not isinstance(payload.get('map'), dict) or not isinstance(payload.get('nodes'), list) or not isinstance(payload.get('roads'), list):
                    raise ApiError('备份地图状态格式无效')
                references = [item.get('url') for item in payload.get('images', []) if isinstance(item, dict)]
                background = payload['map'].get('background') or {}
                if isinstance(background, dict): references.extend((background.get('url'), background.get('original_url')))
                for reference in references:
                    if isinstance(reference, str) and reference.startswith('/uploads/'):
                        filename = reference[len('/uploads/'):]
                        if not re.fullmatch(r'[A-Za-z0-9._-]+', filename) or filename not in upload_names:
                            raise ApiError('备份缺少被地图或图像引用的附件：' + filename[:80])
            check_payload(active)
            maps = 0
            for (payload,) in connection.execute('SELECT payload FROM map_workspaces'):
                check_payload(json.loads(payload)); maps += 1
            if maps < 1: raise ApiError('备份数据库没有地图工作区')
            active_id = active['map'].get('id')
            if not isinstance(active_id, str) or not connection.execute('SELECT 1 FROM map_workspaces WHERE map_id=?', (active_id,)).fetchone():
                raise ApiError('备份当前地图不在工作区列表中')
            for (payload,) in connection.execute('SELECT payload FROM snapshots'):
                check_payload(json.loads(payload))
            return dict(active_map_name=str(active['map'].get('name') or '未命名地图')[:120], map_count=maps,
                        vehicle_count=len(active.get('vehicles', [])), order_count=len(active.get('orders', [])),
                        upload_count=len(upload_names), app_version=str(active['meta'].get('app_version') or '未知'))
        except (sqlite3.DatabaseError, json.JSONDecodeError, OSError, TypeError, KeyError) as exc:
            raise ApiError('备份数据库无法读取或内容损坏') from exc
        finally:
            if 'connection' in locals(): connection.close()

    def preview_restore(self, stream, length):
        if length <= 0 or length > RESTORE_MAX_ARCHIVE:
            raise ApiError('备份 ZIP 不能为空或超过 600 MB', 'payload_too_large', 413)
        token = uuid.uuid4().hex
        stage = self.directory / 'restore-staging' / token
        stage.mkdir(parents=True)
        archive_path = stage / 'backup.zip'
        try:
            with archive_path.open('wb') as output:
                remaining = length
                while remaining:
                    chunk = stream.read(min(1024 * 1024, remaining))
                    if not chunk: raise ApiError('备份上传不完整')
                    output.write(chunk); remaining -= len(chunk)
            files = {}
            total_bytes = 0
            with zipfile.ZipFile(archive_path) as archive:
                entries = archive.infolist()
                if len(entries) > RESTORE_MAX_ENTRIES: raise ApiError('备份 ZIP 文件数量过多')
                for info in entries:
                    name = info.filename
                    if info.is_dir():
                        if name not in ('AlpineOps-backup/', 'AlpineOps-backup/uploads/'):
                            raise ApiError('备份 ZIP 包含意外目录')
                        continue
                    if info.flag_bits & 1 or (info.external_attr >> 16) & 0o170000 == 0o120000:
                        raise ApiError('不支持加密或符号链接的备份 ZIP')
                    if '\\' in name or name.startswith('/') or ':' in name:
                        raise ApiError('备份 ZIP 包含不安全的文件路径')
                    if name not in ('AlpineOps-backup/alpineops.sqlite3', 'AlpineOps-backup/README.txt') and not re.fullmatch(r'AlpineOps-backup/uploads/[A-Za-z0-9._-]+', name):
                        raise ApiError('备份 ZIP 包含意外文件或不安全的文件路径')
                    if name.casefold() in files: raise ApiError('备份 ZIP 包含重复文件名')
                    files[name.casefold()] = info
                    total_bytes += info.file_size
                    if total_bytes > RESTORE_MAX_UNPACKED: raise ApiError('备份解压后超过 640 MB')
                if 'alpineops-backup/alpineops.sqlite3' not in files:
                    raise ApiError('备份 ZIP 缺少 alpineops.sqlite3')
                uploads = stage / 'uploads'; uploads.mkdir()
                extracted = 0
                for name, info in files.items():
                    if name == 'alpineops-backup/readme.txt': continue
                    destination = stage / 'alpineops.sqlite3' if name == 'alpineops-backup/alpineops.sqlite3' else uploads / info.filename.rsplit('/', 1)[-1]
                    with archive.open(info) as source, destination.open('wb') as output:
                        while True:
                            chunk = source.read(1024 * 1024)
                            if not chunk: break
                            extracted += len(chunk)
                            if extracted > RESTORE_MAX_UNPACKED: raise ApiError('备份解压后超过 640 MB')
                            output.write(chunk)
            archive_path.unlink()
            summary = self._inspect_restore_database(stage / 'alpineops.sqlite3', stage / 'uploads')
            with self.lock:
                self._prune_restore_sessions()
                for old_token, session in list(self.restore_sessions.items()):
                    self.restore_sessions.pop(old_token, None)
                    if session['stage'].is_relative_to(self.directory / 'restore-staging'):
                        shutil.rmtree(session['stage'], ignore_errors=True)
                summary.update(token=token, total_bytes=extracted, warnings=[])
                self.restore_sessions[token] = dict(stage=stage, created=time.monotonic(), baseline=self._restore_baseline(), summary=summary)
            return dict(ok=True, preview=summary)
        except (zipfile.BadZipFile, EOFError, RuntimeError, OSError) as exc:
            raise ApiError('备份 ZIP 无法读取或内容损坏') from exc
        finally:
            if token not in self.restore_sessions and stage.exists(): shutil.rmtree(stage)

    def _prune_restore_sessions(self):
        for token, session in list(self.restore_sessions.items()):
            if time.monotonic() - session['created'] > RESTORE_TTL_SECONDS:
                self.restore_sessions.pop(token, None)
                if session['stage'].is_relative_to(self.directory / 'restore-staging'):
                    shutil.rmtree(session['stage'], ignore_errors=True)

    def apply_restore(self, token, confirmed):
        if confirmed is not True: raise ApiError('恢复将替换当前全部工作区数据，请明确确认', 'confirmation_required')
        if not isinstance(token, str) or not re.fullmatch(r'[0-9a-f]{32}', token):
            raise ApiError('恢复预检令牌无效')
        with self.lock:
            self._prune_restore_sessions()
            session = self.restore_sessions.get(token)
            if not session: raise ApiError('恢复预检已失效，请重新选择备份', 'stale_restore', 409)
            if self._restore_baseline() != session['baseline']:
                raise ApiError('预检后当前数据发生变化，请重新预检备份', 'stale_restore', 409)
            stage = session['stage']
            self._inspect_restore_database(stage / 'alpineops.sqlite3', stage / 'uploads')
            backup_root = self.directory / 'backups'; backup_root.mkdir(exist_ok=True)
            rollback_name = 'alpineops-pre-restore-' + dt.datetime.now(TZ).strftime('%Y%m%d-%H%M%S') + '-' + uuid.uuid4().hex[:6]
            rollback = backup_root / rollback_name
            rollback.mkdir()
            marker = self.directory / 'restore-in-progress.json'
            marker.write_text(json.dumps(dict(rollback_name=rollback_name)), encoding='utf-8')
            current_db = self.directory / 'alpineops.sqlite3'
            try:
                self.db.commit()
                self.db.close()
                os.replace(current_db, rollback / 'alpineops.sqlite3')
                os.replace(self.uploads, rollback / 'uploads')
                os.replace(stage / 'alpineops.sqlite3', current_db)
                os.replace(stage / 'uploads', self.uploads)
                self.db = sqlite3.connect(current_db, check_same_thread=False)
                restored = self.get()
                self.save(restored, '从完整备份恢复')
                restored = self.get()
                marker.unlink()
                self.restore_sessions.pop(token, None)
                shutil.rmtree(stage, ignore_errors=True)
                return dict(ok=True, restored=True, rollback_name=rollback_name, state=restored)
            except Exception as exc:
                try:
                    try: self.db.close()
                    except sqlite3.Error: pass
                    displaced = stage / 'failed-install'; displaced.mkdir(exist_ok=True)
                    for item in ('alpineops.sqlite3', 'uploads'):
                        old = rollback / item
                        current = self.directory / item
                        if not old.exists(): continue
                        if current.exists(): os.replace(current, displaced / item)
                        os.replace(old, current)
                    self.db = sqlite3.connect(current_db, check_same_thread=False)
                    self.get()
                    marker.unlink(missing_ok=True)
                    self.restore_sessions.pop(token, None)
                    shutil.rmtree(stage, ignore_errors=True)
                    raise ApiError('恢复失败，当前数据已自动回滚；可重新预检备份', 'restore_rolled_back', 500) from exc
                except ApiError:
                    raise
                except Exception as rollback_exc:
                    raise ApiError('恢复中断且自动回滚失败，请保留数据目录并查看 backups 中的恢复前副本', 'restore_recovery_required', 500) from rollback_exc

    def action(self, endpoint, body):
        with self.lock:
            state = self.get()
            result = {}
            label = endpoint
            if endpoint=='/api/geo/simulate':
                from geo_scenarios import create_bundle
                from snowline import calculate_plan,sync_state
                from dynamic_dispatch import calculate_dynamic,settings
                data,region=create_bundle(body)
                dynamic=settings(body.get('dynamic'),len(data['orders']))
                if dynamic and dynamic['forecast']['enabled'] and dynamic['forecast']['history_source']=='previous':
                    previous=state.get('snowline') or {};old_net=(previous.get('inputs') or {}).get('road_network') or {};old_plan=previous.get('plan') or {}
                    allowed={n['id'] for n in data['road_network']['nodes'] if n['id'] not in body['depot_nodes']}
                    if body.get('area'):
                        a=body['area'];allowed={n['id'] for n in data['road_network']['nodes'] if n['id'] in allowed and a['x1']<=n['display_x']<=a['x2'] and a['y1']<=n['display_y']<=a['y2']}
                    history=[]
                    if old_net.get('region_id')==body['region_id']:
                        old_positions={n['id']:(n.get('lon'),n.get('lat')) for n in old_net.get('nodes',[])}
                        allowed={n['id'] for n in data['road_network']['nodes'] if n['id'] in allowed and old_positions.get(n['id'])==(n.get('lon'),n.get('lat'))}
                        history=[r for r in (old_plan.get('forecast') or {}).get('history',[]) if r['destination_node'] in allowed]
                        run_day='run-'+state['map']['id']
                        history.extend(dict(day=run_day,minute=o['ready_time_min'],destination_node=o['destination_node']) for o in previous['inputs']['orders'] if o.get('dynamic') and o['destination_node'] in allowed)
                    if history:
                        dynamic['forecast']['history']=history[-5000:];dynamic['forecast']['source_label']='累积运行历史（模拟订单）'
                metadata=dict(id=uid('MAP-GEO'),name=data['road_network']['scenario']['name'],version=1,bounds=data['road_network']['bounds'],crs='EPSG:4326',source='osm_simulation',background=None,georeferenced=True)
                model=dict(inputs=data,now_min=0,max_age_min=600,base_clock='2026-11-03T08:00:00+08:00',observations=[],plan=None)
                state=self.new_map_state(state,metadata);state['meta'].update(mode='simulation',scenario='snowline');state['snowline']=model
                state['sources']=[dict(id='osm-real',name=region['region']['name']+' · OpenStreetMap 真实地理数据',type='public_map',status='snapshot',updated_at='2026-11-03',description='真实道路坐标及方向；车辆、订单、通行与车速为仿真假设')]
                started=time.perf_counter()
                if dynamic:calculate_dynamic(model,dynamic)
                else:calculate_plan(model,body.get('iterations',700),body.get('seed',7))
                model['solve_ms']=round((time.perf_counter()-started)*1000)
                sync_state(state);state['meta']['version']+=1;self.save(state,'真实路网上的自定义配送仿真')
                return dict(ok=True,state=self.get())
            if endpoint=='/api/studio/scenario':
                from studio_scenarios import bundle
                from snowline import validate_bundle,calculate_plan,sync_state
                data=validate_bundle(bundle(body.get('scenario','summit')))
                model=dict(inputs=data,now_min=0,max_age_min=600,base_clock='2026-11-03T08:00:00+08:00',observations=[],plan=None)
                metadata=dict(id=uid('MAP-STUDIO'),name=data['road_network']['scenario']['name'],version=1,bounds=None,crs='LOCAL_SCHEMATIC',source='snowline_schematic',background=None,georeferenced=False)
                state=self.new_map_state(state,metadata);state['meta'].update(mode='simulation',scenario='snowline');state['snowline']=model
                started=time.perf_counter();calculate_plan(model,700,7);model['solve_ms']=round((time.perf_counter()-started)*1000)
                sync_state(state);state['meta']['version']+=1;self.save(state,'创建山地仿真场景')
                return dict(ok=True,state=self.get())
            if endpoint=='/api/studio/disruption':
                from snowline import calculate_plan,apply_event,sync_state
                if not state.get('snowline') or not state['snowline'].get('plan'):raise ApiError('请先运行一个场景')
                if body.get('expected_map_id')!=state['map']['id'] or body.get('expected_version')!=state['meta']['version']:raise ApiError('工作区状态已变化，请重试','stale_snowline',409)
                model=state['snowline'];previous=copy.deepcopy(model['plan'])
                if previous.get('dynamic_events'):raise ApiError('动态回放已固定，请从任务配置重新计算')
                counts={}
                for r in previous['vehicles']:
                    for rid in r['road_ids']:counts[rid]=counts.get(rid,0)+1
                depots={n['id'] for n in model['inputs']['road_network']['nodes'] if n.get('type')=='depot'}
                candidates=[e for e in model['feasible_graph']['edges'] if e['from_node'] not in depots and e['to_node'] not in depots]
                if not candidates:raise ApiError('当前场景没有可演示的内部路段')
                edge=max(candidates,key=lambda e:counts.get(e['edge_id'],0))
                apply_event(model,dict(event='condition',edge_id=edge['edge_id'],odd_status='OUTSIDE',risk=.95,reason='模拟落石封路，出发前重新调度'))
                model['previous_plan']=previous;model['disruption_edge']=edge['edge_id']
                started=time.perf_counter();calculate_plan(model,700,7);model['solve_ms']=round((time.perf_counter()-started)*1000)
                sync_state(state);state['meta']['version']+=1;self.save(state,'模拟封路并重新调度')
                return dict(ok=True,state=self.get())
            if state.get('snowline') and endpoint in ('/api/plan','/api/dispatch','/api/import','/api/import/preview','/api/telemetry','/api/telemetry/preview','/api/events','/api/mode','/api/advance','/api/maps/edit','/api/images'):
                raise ApiError('雪线拓扑工作区请使用“雪线调度”中的 L1/L2/L3 操作；地理底图与 GPS 请切回原地图工作区')
            if endpoint in ('/api/snowline/preview','/api/snowline/import'):
                from snowline import read_archive, validate_bundle, evaluate, sync_state
                bundle=read_archive(body['archive']) if 'archive' in body else validate_bundle(json.loads((Path(__file__).parent/'static'/'snowline_bundle.json').read_text(encoding='utf-8')))
                model=dict(inputs=bundle,now_min=0,max_age_min=60,base_clock=state['meta']['clock'],observations=[],plan=None)
                graph=evaluate(model)
                if endpoint.endswith('/preview'):
                    return dict(ok=True,preview=dict(node_count=len(bundle['road_network']['nodes']),road_count=len(bundle['road_network']['edges']),vehicle_count=len(bundle['vehicle_profile']['vehicles']),order_count=len(bundle['orders']),**graph['summary'],warnings=['原始数据为模拟数据，不含经纬度；将显示拓扑示意图。','仅创建独立雪线工作区，原地图及业务数据保留。']))
                if body.get('confirmed') is not True:raise ApiError('请先预检并确认创建独立雪线工作区')
                metadata=dict(id=uid('MAP-SNOW'),name='雪线之上 · 三层调度仿真',version=1,bounds=None,crs='LOCAL_SCHEMATIC',source='snowline_schematic',background=None,georeferenced=False)
                state=self.new_map_state(state,metadata);state['meta'].update(mode='simulation',scenario='snowline');state['snowline']=model
                state['sources']=[dict(id='snowline',name='用户提供的 Snowline 模拟数据',type='simulation',status='local',updated_at=state['meta']['clock'],description='L1 ODD → L2 调度 → L3 反馈；无真实地理坐标或车端控制')]
                sync_state(state);add_log(state,'已整合 Snowline 数据为独立拓扑工作区');label='导入雪线三层仿真'
                state['meta']['version']+=1;self.save(state,label)
                return dict(ok=True,state=self.get())
            if endpoint.startswith('/api/snowline/'):
                from snowline import calculate_plan,apply_event,sync_state
                if not state.get('snowline'):raise ApiError('请先创建或切换到雪线工作区')
                if (state['snowline'].get('plan') or {}).get('dynamic_events'):raise ApiError('动态回放已固定，请从任务配置重新计算')
                if body.get('expected_map_id')!=state['map']['id'] or body.get('expected_version')!=state['meta']['version']:
                    raise ApiError('工作区状态已变化，请刷新后重新操作','stale_snowline',409)
                if endpoint=='/api/snowline/plan':
                    started=time.perf_counter();result=dict(plan=calculate_plan(state['snowline'],body.get('iterations',700),body.get('seed',7)));state['snowline']['solve_ms']=round((time.perf_counter()-started)*1000);label='L2 风险加权调度'
                elif endpoint=='/api/snowline/event':
                    apply_event(state['snowline'],body);label='L3 模拟反馈 · '+str(body.get('event'));add_log(state,label)
                else:raise ApiError('雪线接口不存在','not_found',404)
                sync_state(state);state['meta']['version']+=1;self.save(state,label)
                return dict(ok=True,**result,state=self.get())
            if endpoint in ('/api/maps/preview','/api/maps/raster/preview'):
                return self.preview_map(endpoint,body)
            if endpoint == '/api/import/preview':
                return dict(ok=True,preview=import_records(copy.deepcopy(state),body))
            if endpoint == '/api/telemetry/preview':
                from telemetry import normalize_records
                return dict(ok=True,preview=normalize_records(state,body,apply=False))
            if endpoint == '/api/maps/import':
                if body.get('confirmed') is not True:raise ApiError('导入将创建并切换地图工作空间，需要 confirmed:true','confirmation_required')
                graph=prepare_network(body)
                metadata=dict(id=uid('MAP'),name=text(body.get('name','导入路网'),'地图名称',limit=120),version=1,bounds=graph['bounds'],crs=graph['crs'],source='local_vector',background=None)
                state=self.new_map_state(state,metadata,graph);result=dict(map=metadata,warnings=graph['warnings']);label='导入地图路网'
            elif endpoint == '/api/maps/raster/import':
                if body.get('confirmed') is not True:raise ApiError('导入将创建并切换地图工作空间，需要 confirmed:true','confirmation_required')
                from raster_maps import prepare_raster
                raster=prepare_raster(body);meta=raster['metadata']
                if meta.get('requires_calibration_review'):
                    raise ApiError('控制点误差过大，请重新选择或修正经纬度后预览')
                extent=validate_bounds(meta.get('bounds'))
                mid=uid('MAP');filename=mid+'.png';original=mid+'-original'+raster['original_ext']
                (self.uploads/filename).write_bytes(raster['png_bytes'])
                (self.uploads/original).write_bytes(raster['original_bytes'])
                background=dict(url='/uploads/'+filename,original_url='/uploads/'+original,width=meta['width'],height=meta['height'],bounds=extent,original_width=meta.get('original_width'),original_height=meta.get('original_height'))
                metadata=dict(id=mid,name=text(meta.get('name',body.get('name','本地底图')),'地图名称',limit=120),version=1,bounds=extent,crs='EPSG:4326',source='local_raster',source_crs=meta.get('source_crs'),georeferenced=meta.get('georeferenced',False),background=background)
                if 'calibration' in meta:
                    metadata['calibration']=copy.deepcopy(meta['calibration'])
                    background['calibration']=copy.deepcopy(meta['calibration'])
                state=self.new_map_state(state,metadata);result=dict(map=metadata,warnings=meta.get('warnings',[]));label='导入本地底图'
            elif endpoint == '/api/maps/edit':
                result=self.edit_map(state,body);label='保存地图标注'
            elif endpoint == '/api/maps/switch':
                selected=self.db.execute('SELECT payload FROM map_workspaces WHERE map_id=?',(body.get('map_id'),)).fetchone()
                if not selected:raise ApiError('地图工作空间不存在','not_found',404)
                state=upgrade_state(json.loads(selected[0]));result=dict(map=state['map']);label='切换地图工作空间'
            elif endpoint == '/api/telemetry':
                from telemetry import normalize_records
                result=normalize_records(state,body,apply=True);label='接收 GPS 定位记录'
            elif endpoint == '/api/mode':
                mode=body.get('mode')
                if mode not in ('simulation','live'):raise ApiError('运行模式必须为 simulation 或 live')
                old=state['meta']['mode']
                if mode=='live' and old!='live':
                    state['meta']['simulation_clock']=state['meta']['clock'];state['meta']['clock']=dt.datetime.now(TZ).isoformat()
                if mode=='simulation' and old=='live':state['meta']['clock']=state['meta'].get('simulation_clock',CLOCK)
                if body.get('clock') is not None:
                    if mode!='simulation':raise ApiError('实时模式不能手动设置时钟')
                    stamp(body['clock']);state['meta']['clock']=body['clock']
                state['meta']['mode']=mode
                add_log(state,'运行模式切换：'+('实时数据时钟（不代表已连接终端）' if mode=='live' else '模拟时钟'))
                result=dict(mode=mode);label='切换运行模式'
            elif endpoint == "/api/reset":
                if body.get("confirmed") is not True: raise ApiError("重置会清除本地数据，需要 confirmed:true", "confirmation_required")
                if state['map']['id']!='MAP-LEGACY':raise ApiError('自定义地图请切回演示工作空间后再重置；当前地图与附件保留')
                state = sample_state()
                self.db.execute("DELETE FROM snapshots WHERE map_id='MAP-LEGACY'")
                # Keep original files; other map workspaces and backups may reference them.
                label = "已重置演示数据"
            elif endpoint == "/api/scenario":
                if state['map'].get('source')!='simulation' or state['meta']['mode']!='simulation':raise ApiError('闭环样例仅适用于演示地图与模拟模式')
                step = body.get("step")
                if step == "normal":
                    # Resets simulation state only. User import is retained in history/export.
                    state = sample_state(); label = "正常运行"
                elif step == "obstacle":
                    state["meta"]["clock"] = "2026-10-20T09:41:10+08:00"
                    result = event_action(state, dict(type="obstacle", road_id="R04", vehicle_id="AV02", description="模拟落石占道；AV02 位于 R04 的 46% 处，保持原位"))
                    label = "障碍上报 · R04 禁行"
                elif step == "replan":
                    state["meta"]["clock"] = "2026-10-20T09:41:20+08:00"
                    result = make_plan(state); label = "重规划完成"
                elif step == "restore":
                    state["meta"]["clock"] = "2026-10-20T09:43:00+08:00"
                    result = event_action(state, dict(type="clearance", road_id="R04", confirmed=True, description="模拟运维人员外部清障确认，开放道路；等待重新规划"))
                    label = "外部清障确认 · 道路恢复"
                else: raise ApiError("未知场景步骤")
                state["meta"]["scenario"] = step
            elif endpoint == "/api/events": result = event_action(state, body); label = "事件更新"
            elif endpoint == "/api/plan": result = make_plan(state); label = "生成调度方案"
            elif endpoint == "/api/dispatch": result = dispatch(state, body); label = "保存本地演示方案"
            elif endpoint == "/api/import": result = import_records(state, body); label = "导入 " + str(body.get("kind"))
            elif endpoint == "/api/images": result = upload_image(state, body, self.uploads); label = "导入图像"
            elif endpoint == "/api/replay":
                state = self.snapshot(body.get("snapshot_id")); label = "恢复历史快照"
                add_log(state, "已恢复快照 " + str(body.get("snapshot_id")))
            elif endpoint == "/api/advance":
                if state['meta']['mode']!='simulation':raise ApiError('实时模式不能推进模拟时钟')
                seconds = number(body.get("seconds"), "时间步长", 0, 86400)
                state["meta"]["clock"] = (stamp(state["meta"]["clock"]) + dt.timedelta(seconds=seconds)).isoformat()
                add_log(state, f"演示时钟前进 {seconds} 秒")
                label = "演示时钟前进"
            else: raise ApiError("接口不存在", "not_found", 404)
            state["meta"]["version"] += 1
            self.save(state, label)
            return dict(ok=True, **result, state=self.get())

    def close(self):
        with self.lock: self.db.close()


class LocalServer(ThreadingHTTPServer):
    daemon_threads = True
    def server_close(self):
        super().server_close()
        if getattr(self, "store", None):
            self.store.close()
            self.store = None


def create_server(host="127.0.0.1", port=0, data_dir=None, static_dir=None):
    if host not in ("127.0.0.1", "localhost", "::1"):
        raise ValueError("AlpineOps local server binds only to loopback")
    root = Path(static_dir or Path(__file__).parent / "static").resolve()
    directory = Path(data_dir or Path(__file__).resolve().parents[1] / "data")
    store = Store(directory)

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *_): pass

        def json(self, code, payload, download=False):
            binary = json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(binary)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            if download: self.send_header("Content-Disposition", 'attachment; filename="alpineops-export.json"')
            self.end_headers()
            self.wfile.write(binary)

        def trusted_origin(self):
            expected = {"localhost", "127.0.0.1", "::1"}
            host_header = self.headers.get("Host", "")
            try:
                target = urlsplit("http://" + host_header)
                if target.hostname not in expected or target.port != self.server.server_address[1]:
                    raise ApiError("仅允许本机访问", "forbidden", 403)
                origin = self.headers.get("Origin")
                if origin:
                    source = urlsplit(origin)
                    if source.hostname not in expected or source.port != self.server.server_address[1] or source.scheme != "http":
                        raise ApiError("拒绝跨来源请求", "forbidden", 403)
            except ValueError as exc:
                if isinstance(exc, ApiError): raise
                raise ApiError("请求来源无效", "forbidden", 403) from exc

        def do_GET(self):
            try:
                self.trusted_origin()
                path = unquote(urlsplit(self.path).path)
                if path in ("/api/state", "/api/export"):
                    return self.json(200, store.get(), path == "/api/export")
                if path=='/api/maps':return self.json(200,store.maps())
                if path=='/api/backup':
                    binary=store.backup()
                    self.send_response(200)
                    self.send_header('Content-Type','application/zip')
                    self.send_header('Content-Length',str(len(binary)))
                    self.send_header('Content-Disposition','attachment; filename="AlpineOps-full-backup.zip"')
                    self.send_header('Cache-Control','no-store')
                    self.send_header('X-Content-Type-Options','nosniff')
                    self.end_headers();self.wfile.write(binary);return
                if path.startswith("/api/history/"):
                    return self.json(200, store.snapshot(path.split("/")[-1]))
                if path.startswith("/api/"): raise ApiError("接口不存在", "not_found", 404)
                if path.startswith("/uploads/"):
                    relative, base = path[len("/uploads/"):], store.uploads
                    with store.lock:
                        target = (base / relative).resolve()
                        if not target.is_relative_to(base) or not target.is_file(): raise ApiError("文件不存在", "not_found", 404)
                        binary = target.read_bytes()
                else:
                    relative, base = path.lstrip("/") or "index.html", root
                    target = (base / relative).resolve()
                    if not target.is_relative_to(base) or not target.is_file(): raise ApiError("文件不存在", "not_found", 404)
                    binary = target.read_bytes()
                self.send_response(200)
                mime = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
                self.send_header("Content-Type", mime + ("; charset=utf-8" if mime.startswith("text/") else ""))
                self.send_header("Content-Length", str(len(binary)))
                self.send_header("Cache-Control", "no-cache")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.end_headers()
                self.wfile.write(binary)
            except ApiError as exc: self.json(exc.status, dict(ok=False, error=str(exc), code=exc.code))
            except (ConnectionError, BrokenPipeError): pass

        def do_POST(self):
            try:
                self.trusted_origin()
                path = urlsplit(self.path).path
                if path == '/api/restore/preview':
                    if not self.headers.get('Content-Type', '').startswith('application/zip'):
                        raise ApiError('备份预检必须上传 ZIP 文件', 'unsupported_media_type', 415)
                    size = int(self.headers.get('Content-Length', '0'))
                    return self.json(200, store.preview_restore(self.rfile, size))
                if not self.headers.get("Content-Type", "").startswith("application/json"):
                    raise ApiError("请求必须使用 application/json", "unsupported_media_type", 415)
                size = int(self.headers.get("Content-Length", "0"))
                maximum=75*1024*1024 if path.startswith('/api/maps/raster/') else 18*1024*1024
                if size < 0 or size > maximum: raise ApiError("请求体过大", "payload_too_large", 413)
                body = json.loads(self.rfile.read(size).decode("utf-8")) if size else {}
                if not isinstance(body, dict): raise ApiError("请求必须为 JSON 对象")
                if path == '/api/restore/apply':
                    return self.json(200, store.apply_restore(body.get('token'), body.get('confirmed')))
                self.json(200, store.action(path, body))
            except ApiError as exc: self.json(exc.status, dict(ok=False, error=str(exc), code=exc.code))
            except (UnicodeError, json.JSONDecodeError, ValueError) as exc:
                payload=dict(ok=False,error=str(exc),code=getattr(exc,'code','invalid_input'))
                if getattr(exc,'errors',None):payload['errors']=exc.errors
                self.json(400,payload)
            except (ConnectionError, BrokenPipeError): pass
            except Exception:
                self.json(500, dict(ok=False, error="本地数据操作失败，请检查数据目录权限", code="internal_error"))

    server = LocalServer((host, port), Handler)
    server.store = store
    return server


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--data-dir")
    parser.add_argument("--static-dir")
    args = parser.parse_args()
    server = create_server(port=args.port, data_dir=args.data_dir, static_dir=args.static_dir)
    print("AlpineOps listening on http://127.0.0.1:%s" % server.server_address[1], flush=True)
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally: server.server_close()
