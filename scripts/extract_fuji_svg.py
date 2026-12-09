#!/usr/bin/env python3
"""Extract structured notes from cmdragon Fuji-under-the-mountain SVGs."""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path("/Users/lukas/Documents/音乐/富士山下-素材探索")
OUT = Path("/tmp/fuji_full_events.json")
BPM = 80.0
PPQ_BEAT = 1.0  # duration unit: quarter note
PNAME_PC = {"c": 0, "d": 2, "e": 4, "f": 5, "g": 7, "a": 9, "b": 10}  # F major: B->Bb
DUR_BEATS = {"1": 4.0, "2": 2.0, "4": 1.0, "8": 0.5, "16": 0.25, "32": 0.125}
NOTE_RE = re.compile(
    r'<g class="note" data-pname="([a-g])" data-oct="(-?\d+)" data-dur="(\d+)"[^>]*>\s*<use[^>]*x="([\d.]+)"',
    re.I,
)
STAFF_RE = re.compile(r'<g class="staff" data-n="(\d+)"')
MEASURE_RE = re.compile(r'<g class="measure">')


def midi_of(pname: str, octv: int) -> int:
    return (octv + 1) * 12 + PNAME_PC[pname.lower()]


def spelled(midi: int) -> str:
    names = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]
    return f"{names[midi % 12]}{midi // 12 - 1}"


def parse_page(path: Path) -> list[dict]:
    text = path.read_text(encoding="utf-8")
    starts = [m.start() for m in MEASURE_RE.finditer(text)]
    measures = []
    for i, start in enumerate(starts):
        end = starts[i + 1] if i + 1 < len(starts) else len(text)
        measures.append(text[start:end])
    return measures


def notes_in_staff_block(block: str) -> list[dict]:
    notes = []
    for m in NOTE_RE.finditer(block):
        pname, octv, dur, x = m.group(1), int(m.group(2)), m.group(3), float(m.group(4))
        beats = DUR_BEATS[dur]
        midi = midi_of(pname, octv)
        notes.append({"midi": midi, "beats": beats, "x": x, "pname": pname, "oct": octv})
    return notes


def place_measure(notes: list[dict], bar_beats: float = 4.0) -> list[dict]:
    if not notes:
        return []
    notes = sorted(notes, key=lambda n: (n["x"], n["hand"] != "right", -n["midi"]))
    groups: list[list[dict]] = []
    for n in notes:
        if groups and abs(n["x"] - groups[-1][0]["x"]) <= 12:
            groups[-1].append(n)
        else:
            groups.append([n])
    placed = []
    cursor = 0.0
    for group in groups:
        step = min(n["beats"] for n in group)
        for n in group:
            placed.append({**n, "start_beat": cursor})
        cursor += step
    if cursor > bar_beats + 0.01:
        # keep written durations; overflow is still better than squeezing
        return placed
    if 0 < cursor < bar_beats - 0.01:
        # only shift a trailing incomplete group if the first group is not at the
        # leftmost cluster of a typical new-system measure (x around 1078).
        min_x = min(n["x"] for n in placed)
        if min_x > 4000:
            shift = bar_beats - cursor
            for n in placed:
                n["start_beat"] += shift
    return placed


def extract() -> None:
    events = []
    measure_index = 0
    beat_seconds = 60.0 / BPM
    for page_i in range(1, 6):
        measures = parse_page(ROOT / f"cmdragon-1171wprxf-page-{page_i}.svg")
        for block in measures:
            staff_pos = [(m.start(), int(m.group(1))) for m in STAFF_RE.finditer(block)]
            by_staff = {1: "", 2: ""}
            for si, (pos, n) in enumerate(staff_pos):
                end = staff_pos[si + 1][0] if si + 1 < len(staff_pos) else len(block)
                by_staff[n] = block[pos:end]
            right = notes_in_staff_block(by_staff.get(1, ""))
            left = notes_in_staff_block(by_staff.get(2, ""))
            for n in left:
                n["hand"] = "left"
            for n in right:
                n["hand"] = "right"
            placed = place_measure(left + right)
            for n in placed:
                start = (measure_index * 4.0 + n["start_beat"]) * beat_seconds
                end = start + n["beats"] * beat_seconds
                events.append({
                    "hand": n["hand"],
                    "note": spelled(n["midi"]),
                    "midi": n["midi"],
                    "start": start,
                    "end": end,
                    "measure": measure_index,
                })
            measure_index += 1
    events.sort(key=lambda e: (e["start"], e["midi"]))
    OUT.write_text(json.dumps({"bpm": BPM, "measures": measure_index, "events": events}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "out": str(OUT),
        "measures": measure_index,
        "notes": len(events),
        "duration": events[-1]["end"] if events else 0,
        "range": f"{min(e['midi'] for e in events)}-{max(e['midi'] for e in events)}",
        "first": events[:6],
        "last": events[-4:],
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    extract()
