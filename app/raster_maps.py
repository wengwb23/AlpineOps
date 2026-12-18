"""Bounded local raster ingestion. Geographic tags follow OGC GeoTIFF 1.1.

Display CRS is WGS84 longitude/latitude. North-up EPSG:4326/3857
GeoTIFFs are automatically positioned. Other rasters need explicit bounds
or at least three image-to-WGS84 control points for affine calibration.
No files or network resources are read beyond the supplied image bytes.
"""
from __future__ import annotations

import base64
import binascii
from io import BytesIO
import math
from pathlib import PurePath
import warnings

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_BYTES = 50 * 1024 * 1024
MAX_PIXELS = 50_000_000
MAX_SIDE = 30_000
DISPLAY_SIDE = 4096
RADIUS = 6378137.0


class RasterMapError(ValueError):
    pass


def finite(value, label):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise RasterMapError(label + "必须是有限数值")
    return float(value)


def validate_bounds(bounds):
    if not isinstance(bounds, dict):
        raise RasterMapError("请填写图片对应的西、南、东、北四个 WGS84 经纬度边界")
    result = {k: finite(bounds.get(k), label) for k, label in
              (("west", "西侧经度"), ("south", "南侧纬度"), ("east", "东侧经度"), ("north", "北侧纬度"))}
    w, s, e, n = (result[k] for k in ("west", "south", "east", "north"))
    if not -180 <= w < e <= 180 or not -90 <= s < n <= 90:
        raise RasterMapError("范围无效：经度须在 -180～180 且西小于东；纬度须在 -90～90 且南小于北。不支持跨日期变更线。")
    if e - w < 1e-9 or n - s < 1e-9:
        raise RasterMapError("地图范围过小，无法建立稳定坐标转换")
    return result


def _keys(tags):
    raw = tags.get(34735)
    if not raw:
        return {}
    try:
        raw = tuple(int(v) for v in raw)
        if len(raw) < 4 or raw[0] != 1 or len(raw) < 4 + 4 * raw[3]:
            raise ValueError()
        keys = {}
        for i in range(raw[3]):
            key, location, count, offset = raw[4 + i * 4:8 + i * 4]
            if location == 0 and count == 1:
                keys[key] = offset
        return keys
    except (ValueError, TypeError, OverflowError) as exc:
        raise RasterMapError("GeoTIFF 坐标元数据损坏") from exc


def _geo_info(tags, width, height):
    keys = _keys(tags)
    if not keys:
        return None
    model = keys.get(1024)
    crs = keys.get(3072) if model == 1 else keys.get(2048) if model == 2 else None
    if crs not in (4326, 3857) or (model == 1 and crs != 3857) or (model == 2 and crs != 4326):
        raise RasterMapError(f"暂不自动定位此 GeoTIFF 坐标系（EPSG:{crs or '未知'}）。请转为正北朝上的 EPSG:4326，或按正北朝上图片手动定位。")
    if keys.get(1025, 1) not in (1, 2):
        raise RasterMapError("暂不支持此 GeoTIFF 栅格类型")
    if int(tags.get(274, 1)) != 1:
        raise RasterMapError("GeoTIFF 含图像方向变换，请先转为正北朝上、左上角起始的栅格")
    transform = tags.get(34264)
    if transform:
        values = [finite(v, "GeoTIFF 变换矩阵") for v in transform]
        if len(values) != 16:
            raise RasterMapError("GeoTIFF 变换矩阵须含 16 个值")
        a, b, c, d, e, f, g, h, *_ = values
        if any(abs(values[i]) > 1e-12 for i in (1, 2, 4, 6, 12, 13, 14)) or abs(values[15] - 1) > 1e-12:
            raise RasterMapError("暂不自动定位旋转、倾斜或透视 GeoTIFF，请先重投影为正北朝上栅格")
        sx, sy, x0, y0 = a, -f, d, h
    else:
        scale, tie = tags.get(33550), tags.get(33922)
        if not scale or not tie or len(scale) < 2 or len(tie) < 6:
            raise RasterMapError("GeoTIFF 缺少像素尺度或定位点，无法自动确定范围")
        sx, sy = finite(scale[0], "横向像素尺度"), finite(scale[1], "纵向像素尺度")
        i, j, _, x, y, _ = [finite(v, "GeoTIFF 定位点") for v in tuple(tie)[:6]]
        x0, y0 = x - i * sx, y + j * sy
    if sx <= 0 or sy <= 0:
        raise RasterMapError("暂不自动定位翻转的 GeoTIFF，请先转为正北朝上的栅格")
    if keys.get(1025, 1) == 2:
        x0 -= sx / 2
        y0 += sy / 2
    west, east = x0, x0 + width * sx
    north, south = y0, y0 - height * sy
    source_bounds = dict(west=west, south=south, east=east, north=north)
    if crs == 3857:
        def lon(x): return math.degrees(x / RADIUS)
        def lat(y): return math.degrees(math.atan(math.sinh(max(-710, min(710, y / RADIUS)))))
        if max(abs(west), abs(east), abs(south), abs(north)) > 20037508.343:
            raise RasterMapError("Web Mercator 范围超出支持的全球边界")
        bounds = dict(west=lon(west), south=lat(south), east=lon(east), north=lat(north))
    else:
        if keys.get(2054, 9102) != 9102:
            raise RasterMapError("EPSG:4326 GeoTIFF 必须使用角度单位")
        bounds = source_bounds
    return dict(bounds=validate_bounds(bounds), source_crs=f"EPSG:{crs}", source_bounds=source_bounds)


def _unproject_mercator(image, bounds, source_bounds):
    """Resample north-up Web Mercator into a linear lon/lat display grid."""
    width, height = image.size
    strips = min(height, 512)
    mesh = []
    def source_y(target_y):
        lat = bounds["north"] - target_y / height * (bounds["north"] - bounds["south"])
        y = RADIUS * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))
        return (source_bounds["north"] - y) / (source_bounds["north"] - source_bounds["south"]) * height
    for i in range(strips):
        top = round(height * i / strips)
        bottom = round(height * (i + 1) / strips)
        a, b = source_y(top), source_y(bottom)
        mesh.append(((0, top, width, bottom), (0, a, 0, b, width, b, width, a)))
    return image.transform(image.size, Image.Transform.MESH, mesh, Image.Resampling.BILINEAR)


def _solve_three(matrix, values):
    """Solve a small least-squares normal equation without extra dependencies."""
    rows = [list(row) + [value] for row, value in zip(matrix, values)]
    for col in range(3):
        pivot = max(range(col, 3), key=lambda row: abs(rows[row][col]))
        if abs(rows[pivot][col]) < 1e-10:
            raise RasterMapError("控制点分布过于接近一条直线，请在地图不同位置重新选点")
        rows[col], rows[pivot] = rows[pivot], rows[col]
        scale = rows[col][col]
        rows[col] = [entry / scale for entry in rows[col]]
        for row in range(3):
            if row == col:
                continue
            factor = rows[row][col]
            rows[row] = [left - factor * right for left, right in zip(rows[row], rows[col])]
    return [row[3] for row in rows]


def _fit_control_points(points, width, height):
    if not isinstance(points, list) or not 3 <= len(points) <= 20:
        raise RasterMapError("图片校准需要 3～20 个控制点")
    rows, lons, lats = [], [], []
    for i, point in enumerate(points, 1):
        if not isinstance(point, dict):
            raise RasterMapError(f"控制点 {i} 必须包含像素位置及经纬度")
        x, y = finite(point.get("x"), f"控制点 {i} 横向像素"), finite(point.get("y"), f"控制点 {i} 纵向像素")
        lon, lat = finite(point.get("lon"), f"控制点 {i} 经度"), finite(point.get("lat"), f"控制点 {i} 纬度")
        if not 0 <= x <= width or not 0 <= y <= height:
            raise RasterMapError(f"控制点 {i} 不在图片范围内")
        if not -180 <= lon <= 180 or not -90 <= lat <= 90:
            raise RasterMapError(f"控制点 {i} 经纬度超出 WGS84 范围")
        rows.append((x / width, y / height, 1.0))
        lons.append(lon)
        lats.append(lat)
    spread = max(abs((b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]))
                 for i, a in enumerate(rows) for j, b in enumerate(rows[i+1:], i+1)
                 for c in rows[j+1:])
    if spread < 1e-4:
        raise RasterMapError("控制点分布过于接近一条直线，请在地图不同位置重新选点")
    normal = [[sum(row[i]*row[j] for row in rows) for j in range(3)] for i in range(3)]
    longitude = _solve_three(normal, [sum(row[i]*v for row, v in zip(rows, lons)) for i in range(3)])
    latitude = _solve_three(normal, [sum(row[i]*v for row, v in zip(rows, lats)) for i in range(3)])
    a, b, c = longitude
    d, e, f = latitude
    det = a*e-b*d
    if abs(det) < 1e-18 or abs(det) / max(math.hypot(a, d)*math.hypot(b, e), 1e-20) < 1e-4:
        raise RasterMapError("控制点经纬度无法确定稳定的二维地图范围，请检查是否填错或重复")
    corners = [(0, 0), (1, 0), (0, 1), (1, 1)]
    world = [(a*x+b*y+c, d*x+e*y+f) for x, y in corners]
    bounds = validate_bounds(dict(west=min(p[0] for p in world), east=max(p[0] for p in world),
                                  south=min(p[1] for p in world), north=max(p[1] for p in world)))
    mid_lat = (bounds["north"] + bounds["south"]) / 2
    meters_lon = 111_320 * math.cos(math.radians(mid_lat))
    errors = [math.hypot((a*x+b*y+c-lon)*meters_lon, (d*x+e*y+f-lat)*111_320)
              for (x, y, _), lon, lat in zip(rows, lons, lats)]
    return dict(bounds=bounds, coefficients=(a/width, b/height, c, d/width, e/height, f),
                point_count=len(points), rms_error_m=round(math.sqrt(sum(v*v for v in errors)/len(errors)), 2),
                max_error_m=round(max(errors), 2), points=points)


def _warp_control_points(image, calibration):
    bounds = calibration["bounds"]
    west, north = bounds["west"], bounds["north"]
    lon_span, lat_span = bounds["east"]-west, north-bounds["south"]
    aspect = lon_span * max(math.cos(math.radians((north+bounds["south"])/2)), .01) / lat_span
    pixels = min(image.width * image.height, DISPLAY_SIDE * DISPLAY_SIDE)
    out_width = max(1, round(math.sqrt(pixels * aspect)))
    out_height = max(1, round(math.sqrt(pixels / aspect)))
    scale = min(1, DISPLAY_SIDE / max(out_width, out_height))
    out_width, out_height = max(1, round(out_width*scale)), max(1, round(out_height*scale))
    a, b, c, d, e, f = calibration["coefficients"]
    determinant = a*e-b*d
    dx, dy = lon_span/out_width, lat_span/out_height
    transform = (e*dx/determinant, b*dy/determinant, (e*(west-c)-b*(north-f))/determinant,
                 -d*dx/determinant, -a*dy/determinant, (-d*(west-c)+a*(north-f))/determinant)
    return image.convert("RGBA").transform((out_width, out_height), Image.Transform.AFFINE,
                                            transform, resample=Image.Resampling.BILINEAR,
                                            fillcolor=(0, 0, 0, 0))


def prepare_raster(body):
    if not isinstance(body, dict):
        raise RasterMapError("图片请求必须为对象")
    name = body.get("name", "本地地图")
    if not isinstance(name, str) or not name.strip() or len(name) > 200:
        raise RasterMapError("地图名称应为 1～200 个字符")
    name = PurePath(name).name.strip()
    encoded = body.get("base64")
    if not isinstance(encoded, str) or len(encoded) > MAX_BYTES * 4 // 3 + 1024:
        raise RasterMapError("地图文件不能为空，且不能超过 50 MB")
    if encoded.startswith("data:"):
        if ";base64," not in encoded[:200]:
            raise RasterMapError("图像 data URL 格式无效")
        encoded = encoded.split(",", 1)[1]
    try:
        raw = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise RasterMapError("图像 base64 编码无效") from exc
    if not raw or len(raw) > MAX_BYTES:
        raise RasterMapError("地图文件不能为空，且不能超过 50 MB")
    notes, auto, calibration = [], None, None
    requires_calibration_review = False
    supplied = body.get("bounds")
    control_points = body.get("control_points")
    if supplied is not None and control_points is not None:
        raise RasterMapError("请在四至范围和控制点校准中选择一种定位方式")
    manual = validate_bounds(supplied) if supplied is not None else None
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            image = Image.open(BytesIO(raw))
            fmt = image.format
            if fmt not in ("PNG", "JPEG", "WEBP", "TIFF"):
                raise RasterMapError("地图仅支持 PNG、JPG、WebP、TIFF / GeoTIFF")
            ow, oh = image.size
            if ow * oh > MAX_PIXELS or max(ow, oh) > MAX_SIDE:
                raise RasterMapError("图片超过 5000 万像素或单边超过 30000 像素，请先裁剪或降采样")
            if fmt == "TIFF":
                bits = image.tag_v2.get(258, (8,))
                bits = (bits,) if isinstance(bits, int) else bits
                if any(int(v) > 8 for v in bits) or int(image.tag_v2.get(277, 1)) > 4:
                    raise RasterMapError("当前仅支持 8 位可视地图；高程或多光谱数值栅格请先渲染为地图图片。")
                try:
                    auto = _geo_info(image.tag_v2, ow, oh)
                except RasterMapError as exc:
                    notes.append(str(exc))
                if getattr(image, "n_frames", 1) > 1:
                    notes.append("多页 TIFF 仅使用第一页作为底图，其他页面不参与地图显示。")
            # Scalar DEM/multispectral data needs a rendering style; never silently
            # clip elevations or spectral values and present them as natural imagery.
            if image.mode in ("I", "F", "I;16", "I;16B", "I;16L"):
                raise RasterMapError("当前仅支持 8 位灰度 / RGB / RGBA 可视地图；高程或多光谱数值栅格请先渲染为地图图片。")
            image.load()
            if not auto or manual or control_points is not None:
                image = ImageOps.exif_transpose(image)
                ow, oh = image.size
            if control_points is not None:
                calibration = _fit_control_points(control_points, ow, oh)
                bounds, georeferenced = calibration["bounds"], True
                notes.append(f"已用 {calibration['point_count']} 个控制点将图片校准为正北朝上 WGS84 底图。")
                diagonal = math.hypot((bounds["east"]-bounds["west"])*111_320*math.cos(math.radians((bounds["north"]+bounds["south"])/2)),
                                      (bounds["north"]-bounds["south"])*111_320)
                if calibration["point_count"] >= 4 and calibration["max_error_m"] > max(20, diagonal*.005):
                    requires_calibration_review = True
                    notes.append(f"控制点最大残差约 {calibration['max_error_m']} 米，偏差过大；请修正点位或经纬度后重新预览。")
                image = _warp_control_points(image, calibration)
            else:
                if manual:
                    bounds, georeferenced = manual, False
                    notes.append("使用手动经纬度范围；须保证图片正北朝上、经纬度网格线性，否则图像与定位可能不一致。")
                elif auto:
                    bounds, georeferenced = auto["bounds"], True
                else:
                    bounds, georeferenced = None, False
                    notes.append("请填写地图四至经纬度范围。图片本身不包含可计算的道路，导入后需标注节点和路段。")
                image = image.convert("RGBA" if "A" in image.getbands() or "transparency" in image.info else "RGB")
                image.thumbnail((DISPLAY_SIDE, DISPLAY_SIDE), Image.Resampling.LANCZOS)
            if auto and not manual and control_points is None and auto["source_crs"] == "EPSG:3857":
                image = _unproject_mercator(image, bounds, auto["source_bounds"])
                notes.append("已将 Web Mercator 重采样到 WGS84 经纬度显示网格；原始文件另行保留。")
            out = BytesIO()
            image.save(out, "PNG", compress_level=6)
            width, height = image.size
    except RasterMapError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise RasterMapError("地图像素数超出安全上限，请先降采样") from exc
    except (UnidentifiedImageError, OSError, ValueError, OverflowError, TypeError, SyntaxError) as exc:
        raise RasterMapError("无法读取地图图像，文件可能损坏或使用了不支持的 TIFF 压缩 / 通道格式") from exc
    if max(ow, oh) > DISPLAY_SIDE:
        notes.append(f"显示图已缩小至 {width}×{height}；原始 {ow}×{oh} 文件保留。")
    calibration_summary = (dict(method="control_points_affine", point_count=calibration["point_count"],
                                rms_error_m=calibration["rms_error_m"], max_error_m=calibration["max_error_m"],
                                points=calibration["points"]) if calibration else None)
    metadata = dict(name=name, width=width, height=height, original_width=ow, original_height=oh,
                    bounds=bounds, crs="EPSG:4326", source_crs=auto["source_crs"] if auto else None,
                    georeferenced=georeferenced, requires_bounds=bounds is None,
                    requires_calibration_review=requires_calibration_review, warnings=notes,
                    calibration=calibration_summary, format=fmt, original_size_bytes=len(raw), renderer="本地栅格底图 v1.2")
    return dict(metadata=metadata, png_bytes=out.getvalue(), original_bytes=raw,
                original_ext={"PNG": ".png", "JPEG": ".jpg", "WEBP": ".webp", "TIFF": ".tif"}[fmt])
