#!/usr/bin/env python3
"""Extract falling notes from the split-keyboard Someone in the Crowd follow video."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

import numpy as np

VIDEO = Path("/Users/lukas/Documents/音乐/Someone-in-the-Crowd-钢琴跟练/Someone-in-the-Crowd-新版钢琴跟练.mp4")
OUT = Path("/tmp/someone_events.json")
HIT_Y = (772, 788)

# Screenshot labels: left G1–F3, right A3–C6.
LEFT_WHITES = [31, 33, 35, 36, 38, 40, 41, 43, 45, 47, 48, 50, 52, 53]
RIGHT_WHITES = [57, 59, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84]
LEFT_X0, LEFT_X1 = 48, 308
RIGHT_X0, RIGHT_X1 = 348, 664


def white_boxes(x0: int, x1: int, midis: list[int]) -> list[tuple[int, int, int]]:
    n = len(midis)
    boxes = []
    for i, midi in enumerate(midis):
        a = x0 + round(i * (x1 - x0) / n)
        b = x0 + round((i + 1) * (x1 - x0) / n)
        pad = max(2, (b - a) // 6)
        boxes.append((midi, a + pad, b - pad))
    return boxes


def black_after(midi: int) -> bool:
    return midi % 12 in (0, 2, 5, 7, 9)  # C D F G A have a black key after


def black_boxes(whites: list[tuple[int, int, int]]) -> list[tuple[int, int, int]]:
    boxes = []
    for i, (midi, x0, x1) in enumerate(whites[:-1]):
        if not black_after(midi):
            continue
        edge = (x1 + whites[i + 1][1]) // 2
        pad = 5
        boxes.append((midi + 1, edge - pad, edge + pad))
    return boxes


def probe(path: Path) -> tuple[float, int, int]:
    data = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,avg_frame_rate", "-of", "json", str(path),
    ]))
    s = data["streams"][0]
    num, den = s["avg_frame_rate"].split("/")
    return float(num) / float(den), int(s["width"]), int(s["height"])


def is_falling(patch: np.ndarray) -> bool:
    r, g, b = patch.reshape(-1, 3).mean(axis=0)
    mx = max(r, g, b)
    mn = min(r, g, b)
    if mx < 90:
        return False
    # mauve / peach falling bars vs dark plum background
    if mx - mn < 12 and mx < 140:
        return False
    return (r > 130 and mx - mn > 18) or (mx > 150 and mx - mn > 22)


def extract() -> None:
    fps, width, height = probe(VIDEO)
    left_w = white_boxes(LEFT_X0, LEFT_X1, LEFT_WHITES)
    right_w = white_boxes(RIGHT_X0, RIGHT_X1, RIGHT_WHITES)
    keys = [(m, x0, x1, "left") for m, x0, x1 in left_w + black_boxes(left_w)]
    keys += [(m, x0, x1, "right") for m, x0, x1 in right_w + black_boxes(right_w)]
    print(f"someone: {width}x{height} fps={fps:.3f} keys={len(keys)}")

    frame_size = width * height * 3
    proc = subprocess.Popen(
        ["ffmpeg", "-nostdin", "-v", "error", "-i", str(VIDEO),
         "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
        stdout=subprocess.PIPE, bufsize=frame_size * 4,
    )
    active: dict[int, dict] = {}
    events: list[dict] = []
    frame_index = 0
    on_counts: list[int] = []

    def close(midi: int, end_frame: int) -> None:
        rec = active.pop(midi)
        if (end_frame - rec["start_frame"]) / fps < 0.05:
            return
        events.append({
            "hand": rec["hand"],
            "note": rec["note"],
            "midi": midi,
            "start": rec["start_frame"] / fps,
            "end": end_frame / fps,
        })

    names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

    def spelled(midi: int) -> str:
        return f"{names[midi % 12]}{midi // 12 - 1}"

    assert proc.stdout is not None
    try:
        while True:
            raw = proc.stdout.read(frame_size)
            if not raw or len(raw) != frame_size:
                break
            frame = np.frombuffer(raw, dtype=np.uint8).reshape(height, width, 3)
            lit: dict[int, str] = {}
            for midi, x0, x1, hand in keys:
                patch = frame[HIT_Y[0]:HIT_Y[1], max(0, x0):min(width, x1)]
                if patch.size == 0:
                    continue
                if is_falling(patch):
                    lit[midi] = hand
            on_counts.append(len(lit))
            for midi, hand in lit.items():
                if midi not in active:
                    active[midi] = {"start_frame": frame_index, "hand": hand, "note": spelled(midi)}
            for midi in list(active):
                if midi not in lit:
                    close(midi, frame_index)
            frame_index += 1
    finally:
        for midi in list(active):
            close(midi, frame_index)
        proc.stdout.close()
        proc.wait()

    events.sort(key=lambda e: (e["start"], e["midi"]))
    summary = {
        "source": VIDEO.name,
        "fps": fps,
        "frames": frame_index,
        "duration": frame_index / fps if fps else 0,
        "note_count": len(events),
        "max_polyphony": max(on_counts) if on_counts else 0,
        "events": events,
    }
    OUT.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({k: summary[k] for k in summary if k != "events"}, ensure_ascii=False, indent=2))
    for e in events[:16]:
        print(f"  t={e['start']:.3f}-{e['end']:.3f} {e['note']} {e['hand']}")


if __name__ == "__main__":
    extract()
