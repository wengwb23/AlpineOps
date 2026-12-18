"""Offline Windows shell for Alpine Ops. No cloud service is required."""
from __future__ import annotations

import argparse
import ctypes
import hashlib
import logging
import os
from pathlib import Path
import signal
import subprocess
import sys
import threading
import time
import webbrowser

from backend import create_server


def resources() -> Path:
    return Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))


def default_data_dir() -> Path:
    base = os.environ.get("LOCALAPPDATA")
    return (Path(base) if base else Path.home() / "AppData" / "Local") / "AlpineOps"


def message(text: str, error: bool = False) -> None:
    if os.name == "nt":
        ctypes.windll.user32.MessageBoxW(None, text, "山行 · Alpine Ops", 0x10 if error else 0x40)
    else:
        print(text, file=sys.stderr)


def edge_executable() -> Path | None:
    for env in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"):
        base = os.environ.get(env)
        if base:
            candidate = Path(base) / "Microsoft" / "Edge" / "Application" / "msedge.exe"
            if candidate.is_file():
                return candidate
    return None


def open_browser(url: str, data_dir: Path) -> None:
    """Prefer a dedicated Edge window; keep the backend alive for that session."""
    edge = edge_executable()
    if edge:
        proc = subprocess.Popen([
            str(edge), f"--app={url}", f"--user-data-dir={data_dir / 'edge-profile'}",
            "--no-first-run", "--disable-extensions", "--window-size=1500,940",
        ], creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        started = time.monotonic()
        proc.wait()
        if time.monotonic() - started >= 3:
            return
        # An existing Edge session may have accepted the new window and exited
        # the transient process. The explicit controller prevents an orphan server.
    else:
        webbrowser.open(url)
    message(f"山行已在浏览器中打开。\n\n本地地址：{url}\n\n使用期间请保留此提示；点击“确定”将关闭本地服务。")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="山行 · 离线无人车监控与调度平台")
    parser.add_argument("--headless", action="store_true", help="只启动本机服务，供联调使用")
    parser.add_argument("--browser", action="store_true", help="使用浏览器专用窗口")
    parser.add_argument("--port", type=int, default=0, help="固定本机端口，默认自动分配")
    parser.add_argument("--data-dir", type=Path, default=default_data_dir())
    parser.add_argument("--debug", action="store_true")
    args = parser.parse_args(argv)
    if not 0 <= args.port <= 65535:
        parser.error("端口须在 0 到 65535 之间")
    args.data_dir.mkdir(parents=True, exist_ok=True)
    mutex = None
    if os.name == "nt":
        # Each database has one desktop owner. Test/preview instances with a
        # dedicated data directory remain independent.
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.CreateMutexW.restype = ctypes.c_void_p
        kernel.CreateMutexW.argtypes = (ctypes.c_void_p, ctypes.c_bool, ctypes.c_wchar_p)
        mutex_name = "Local\\AlpineOps-" + hashlib.sha256(str(args.data_dir.resolve()).lower().encode()).hexdigest()[:24]
        mutex = kernel.CreateMutexW(None, False, mutex_name)
        if ctypes.get_last_error() == 183:
            if mutex:
                kernel.CloseHandle(ctypes.c_void_p(mutex))
            message("此工作空间的山行 App 已在运行。请切换到已有窗口；如需联调，请指定独立的 --data-dir。")
            return 0
    logging.basicConfig(filename=args.data_dir / "desktop.log", encoding="utf-8",
                        level=logging.DEBUG if args.debug else logging.INFO,
                        format="%(asctime)s %(levelname)s %(message)s")
    # Windowed PyInstaller has no console handles; a few dependencies write to them.
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")
    server = None
    try:
        server = create_server(host="127.0.0.1", port=args.port,
                               data_dir=str(args.data_dir),
                               static_dir=str(resources() / "static"))
        threading.Thread(target=server.serve_forever, daemon=True, name="AlpineOpsLocalAPI").start()
        url = f"http://127.0.0.1:{server.server_address[1]}/"
        (args.data_dir / "runtime-url.txt").write_text(url, encoding="utf-8")
        logging.info("Local App started at %s", url)
        if args.headless:
            print(url, flush=True)
            stopping = threading.Event()
            signal.signal(signal.SIGINT, lambda *_: stopping.set())
            signal.signal(signal.SIGTERM, lambda *_: stopping.set())
            stopping.wait()
        elif args.browser:
            open_browser(url, args.data_dir)
        else:
            try:
                import webview
                webview.settings['ALLOW_DOWNLOADS'] = True
                webview.create_window("山行 1.3.1 · Alpine Ops", url, width=1500, height=940,
                                      min_size=(1060, 720), background_color="#f5f6f2",
                                      text_select=True)
                webview.start(gui="edgechromium", debug=args.debug,
                              storage_path=str(args.data_dir / "webview"), private_mode=False)
            except Exception:
                logging.exception("WebView2 window unavailable; falling back to a local browser window")
                open_browser(url, args.data_dir)
        return 0
    except Exception as exc:
        logging.exception("App failed to start")
        message(f"山行启动失败：{exc}\n\n日志：{args.data_dir / 'desktop.log'}", error=True)
        return 1
    finally:
        if server:
            server.shutdown()
            server.server_close()
        if mutex:
            kernel.CloseHandle(ctypes.c_void_p(mutex))
        logging.info("App stopped")


if __name__ == "__main__":
    raise SystemExit(main())
