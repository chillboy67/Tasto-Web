#!/usr/bin/env python3
"""
第十一步真机浏览器（Google Chrome）离线冷启动、键位布局、双谱渲染、防卡键与资源稳定性 E2E 验证脚本。
完全运行于本地 dist/ 静态服务，拦截并校验零外网请求。
"""
import functools
import http.server
import json
import os
import socketserver
import sys
import threading
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT / "dist"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def start_static_server(directory: Path):
    handler = functools.partial(QuietHandler, directory=str(directory))
    server = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def find_chrome_executable():
    candidates = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
    ]
    for path in candidates:
        if os.path.exists(path):
            return path
    return None


def main():
    if not DIST_DIR.exists():
        print("dist/ directory not found; run npm run build first", file=sys.stderr)
        sys.exit(1)

    server, port = start_static_server(DIST_DIR)
    base_url = f"http://127.0.0.1:{port}"
    external_requests = []
    console_errors = []
    page_errors = []

    report = {
        "browser": "Google Chrome",
        "baseUrl": base_url,
        "externalRequestCount": 0,
        "consoleErrors": [],
        "pageErrors": [],
        "serviceWorkerActivated": False,
        "offlineColdReloadPassed": False,
        "offlineSampleFetchPassed": False,
        "offlineLazySongFetchPassed": False,
        "offlineMissingFallback503": False,
        "azertyKeycapVerified": False,
        "bluetoothProfileCalibrationMs": None,
        "freePlaySamplesDecoded": False,
        "chordPressCount": 0,
        "spaceSustainBadgeShown": False,
        "spaceSustainClearedVisualKeys": False,
        "blurNoStuckKeys": False,
        "staffSvgRendered": False,
        "domNodesBeforeSoak": 0,
        "domNodesAfterSoak": 0,
        "domGrowth": 0,
        "jsHeapBeforeMb": None,
        "jsHeapAfterMb": None,
        "webMidiApiPresent": False,
        "passed": False,
    }

    try:
        with sync_playwright() as p:
            exe = find_chrome_executable()
            launch_kwargs = {
                "headless": True,
                "args": [
                    "--autoplay-policy=no-user-gesture-required",
                    "--enable-precise-memory-info",
                ],
            }
            if exe:
                launch_kwargs["executable_path"] = exe
            browser = p.chromium.launch(**launch_kwargs)
            report["browser"] = f"Chrome/{browser.version}"

            context = browser.new_context(viewport={"width": 1440, "height": 900})

            def handle_route(route):
                url = route.request.url
                if (
                    url.startswith(base_url)
                    or url.startswith("data:")
                    or url.startswith("blob:")
                ):
                    route.continue_()
                else:
                    external_requests.append(url)
                    route.abort()

            context.route("**/*", handle_route)
            page = context.new_page()
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text)
                if msg.type == "error"
                else None,
            )
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            # 1. 首次冷启动并等待 Service Worker 激活并完成离线预缓存
            page.goto(base_url, wait_until="networkidle")
            page.wait_for_selector("h1.app-title")

            sw_ready = page.evaluate(
                """async () => {
                  if (!('serviceWorker' in navigator)) return false;
                  const reg = await navigator.serviceWorker.ready;
                  if (!reg || !reg.active) return false;
                  // 等待 precache 写入完成
                  const keys = await caches.keys();
                  return keys.some(k => k.startsWith('piano-simulator-offline-'));
                }"""
            )
            report["serviceWorkerActivated"] = bool(sw_ready)
            report["webMidiApiPresent"] = bool(
                page.evaluate("typeof navigator.requestMIDIAccess === 'function'")
            )

            # 2. 切换严格离线模式，执行完整冷刷新（离线冷启动验证）
            context.set_offline(True)
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("h1.app-title", timeout=10000)
            offline_checks = page.evaluate(
                """async () => {
                  const online = navigator.onLine;
                  const sampleResp = await fetch('./samples/C4.mp3');
                  const sampleBuf = await sampleResp.arrayBuffer();
                  const songResp = await fetch('./songs/scores/classical-28-turkish-march.score.json');
                  const songJson = await songResp.json();
                  const missingResp = await fetch('./songs/non-existent-corrupted.score.json');
                  return {
                    online,
                    sampleOk: sampleResp.ok && sampleBuf.byteLength > 10000,
                    songOk: songResp.ok && Array.isArray(songJson.notes) && songJson.notes.length > 0,
                    missingStatus: missingResp.status,
                  };
                }"""
            )
            report["offlineColdReloadPassed"] = not offline_checks["online"]
            report["offlineSampleFetchPassed"] = bool(offline_checks["sampleOk"])
            report["offlineLazySongFetchPassed"] = bool(offline_checks["songOk"])
            report["offlineMissingFallback503"] = offline_checks["missingStatus"] == 503

            # 3. 仍在完全离线状态下：测试设置页 AZERTY 布局 + 蓝牙延迟配置
            page.click('[data-nav="settings"]')
            page.wait_for_selector("#setting-keyboard-layout")
            page.select_option("#setting-keyboard-layout", "azerty")
            page.select_option("#setting-audio-profile", "bluetooth")
            bt_val = page.eval_on_selector(
                "#setting-latency-calibration", "el => Number(el.value)"
            )
            report["bluetoothProfileCalibrationMs"] = bt_val
            page.select_option("#setting-audio-profile", "wired")

            # 4. 完全离线状态下进入自由弹奏：解锁采样、验证 AZERTY 键帽、和弦按压、Space 延音、失焦防卡键
            page.click('[data-nav="free_play"]')
            page.wait_for_selector('button.piano-key[data-midi="60"]')
            c4_text = page.locator('button.piano-key[data-midi="60"]').inner_text()
            report["azertyKeycapVerified"] = "Q" in c4_text

            # 点击启动自由弹奏（离线解码 30 个 MP3 采样）
            start_btn = page.locator("button", has_text="开始自由弹奏")
            if start_btn.count() > 0:
                start_btn.first.click()
            else:
                page.locator(".performance-area").focus()
            page.wait_for_function(
                "() => !document.querySelector('button.piano-key[data-midi=\"60\"]').disabled",
                timeout=15000,
            )
            report["freePlaySamplesDecoded"] = True

            page.locator(".performance-area").focus()
            # 物理 KeyA / KeyD / KeyG 组成 C 大三和弦
            page.keyboard.down("KeyA")
            page.keyboard.down("KeyD")
            page.keyboard.down("KeyG")
            time.sleep(0.1)
            report["chordPressCount"] = page.locator("button.piano-key.pressed").count()

            # 踩下 Space 延音后松开琴键：视觉键应立即抬起，同时显示空格延音状态
            page.keyboard.down("Space")
            page.keyboard.up("KeyA")
            page.keyboard.up("KeyD")
            page.keyboard.up("KeyG")
            time.sleep(0.1)
            report["spaceSustainBadgeShown"] = (
                page.locator(".sustain-badge", has_text="空格延音踩下").count() > 0
            )
            report["spaceSustainClearedVisualKeys"] = (
                page.locator("button.piano-key.pressed").count() == 0
            )
            page.keyboard.up("Space")

            # 按住键后触发失焦：不得残留任何卡键
            page.keyboard.down("KeyA")
            page.keyboard.down("KeyS")
            time.sleep(0.05)
            page.evaluate("window.dispatchEvent(new Event('blur'))")
            time.sleep(0.1)
            report["blurNoStuckKeys"] = (
                page.locator("button.piano-key.pressed").count() == 0
            )

            # 5. 完全离线状态下进入歌曲跟练，验证五线谱 SVG 渲染与切歌/切主题/切谱面稳定性（资源无增长）
            page.click('[data-nav="practice"]')
            page.wait_for_selector(".song-notation")
            staff_btn = page.locator("button", has_text="五线谱")
            if staff_btn.count() > 0:
                staff_btn.first.click()
                page.wait_for_selector(".song-notation-staff svg", timeout=10000)
                report["staffSvgRendered"] = (
                    page.locator(".song-notation-staff svg").count() > 0
                )

            # 记录压测前 DOM 与 JS Heap
            before_metrics = page.evaluate(
                """() => ({
                  dom: document.querySelectorAll('*').length,
                  heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576 * 10) / 10 : null,
                })"""
            )
            report["domNodesBeforeSoak"] = before_metrics["dom"]
            report["jsHeapBeforeMb"] = before_metrics["heap"]

            moods = ["night", "rain", "warm", "forest", "dawn", "minimal"]
            for idx in range(12):
                mood = moods[idx % len(moods)]
                page.click(f'button[data-mood="{mood}"]')
                if idx % 2 == 0:
                    page.locator("button", has_text="简谱").first.click()
                else:
                    page.locator("button", has_text="五线谱").first.click()
            page.click('button[data-theme-action="auto"]')
            page.locator("button", has_text="五线谱").first.click()
            page.wait_for_selector(".song-notation-staff svg", timeout=10000)

            after_metrics = page.evaluate(
                """() => ({
                  dom: document.querySelectorAll('*').length,
                  heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576 * 10) / 10 : null,
                })"""
            )
            report["domNodesAfterSoak"] = after_metrics["dom"]
            report["domGrowth"] = after_metrics["dom"] - before_metrics["dom"]
            report["jsHeapAfterMb"] = after_metrics["heap"]

            context.set_offline(False)
            browser.close()

    finally:
        server.shutdown()

    # 过滤掉专门触发的 503 测试可能产生的浏览器自带 Failed to load resource 控制台日志
    unexpected_console = [
        err for err in console_errors if "503" not in err and "non-existent-corrupted" not in err
    ]
    report["externalRequestCount"] = len(external_requests)
    report["consoleErrors"] = unexpected_console
    report["pageErrors"] = page_errors
    report["passed"] = (
        len(external_requests) == 0
        and len(unexpected_console) == 0
        and len(page_errors) == 0
        and report["serviceWorkerActivated"]
        and report["offlineColdReloadPassed"]
        and report["offlineSampleFetchPassed"]
        and report["offlineLazySongFetchPassed"]
        and report["offlineMissingFallback503"]
        and report["azertyKeycapVerified"]
        and report["bluetoothProfileCalibrationMs"] == 120
        and report["freePlaySamplesDecoded"]
        and report["chordPressCount"] == 3
        and report["spaceSustainBadgeShown"]
        and report["spaceSustainClearedVisualKeys"]
        and report["blurNoStuckKeys"]
        and report["staffSvgRendered"]
        and abs(report["domGrowth"]) <= 50
    )

    print("BROWSER_VERIFY_REPORT=" + json.dumps(report, ensure_ascii=False))
    sys.exit(0 if report["passed"] else 1)


if __name__ == "__main__":
    main()
