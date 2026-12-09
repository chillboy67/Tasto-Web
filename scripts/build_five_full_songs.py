#!/usr/bin/env python3
"""Build all 5 verified full-length Schema v1 ScoreModel files."""
from __future__ import annotations

import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCORES_DIR = ROOT / "scores"
FOLLOW_FULL_DIR = SCORES_DIR / "follow-full"

PPQ = 480
GRID = 60
BAR_TICKS = PPQ * 4  # 1920 for 4/4

SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]
NOTE_TO_PC = {
    "C": 0, "C#": 1, "DB": 1, "D": 2, "D#": 3, "EB": 3, "E": 4, "FB": 4,
    "F": 5, "E#": 5, "F#": 6, "GB": 6, "G": 7, "G#": 8, "AB": 8, "A": 9,
    "A#": 10, "BB": 10, "B": 11, "CB": 11, "B#": 0,
}


def q(tick: int) -> int:
    return max(0, round(tick / GRID) * GRID)


def dur_q(duration: int) -> int:
    return max(GRID, round(duration / GRID) * GRID)


def parse_note_name(name: str) -> int:
    raw = name.strip().replace("♯", "#").replace("♭", "b")
    i = 2 if len(raw) > 1 and raw[1] in "#b" else 1
    letter = raw[:i].upper()
    if letter.endswith("B") and len(letter) == 2 and letter[0] != "B":
        letter = letter[0] + "B"
    octave = int(raw[i:])
    return (octave + 1) * 12 + NOTE_TO_PC[letter]


def spelled_from_midi(midi: int, prefer_flats: bool) -> str:
    names = FLAT if prefer_flats else SHARP
    return f"{names[midi % 12]}{midi // 12 - 1}"


def emit_rests(
    hand: str,
    staff: str,
    voice: int,
    occupied: list[tuple[int, int]],
    measure_starts: list[int],
    duration_tick: int,
) -> list[dict]:
    rests = []
    cursor = 0
    for start, end in sorted(occupied):
        if start > cursor:
            rest_cursor = cursor
            while rest_cursor < start:
                next_bar = next((ms for ms in measure_starts if ms > rest_cursor), duration_tick)
                chunk_end = min(start, next_bar)
                if chunk_end > rest_cursor:
                    rests.append({
                        "startTick": rest_cursor,
                        "durationTick": chunk_end - rest_cursor,
                        "hand": hand,
                        "voice": voice,
                        "staff": staff,
                    })
                rest_cursor = chunk_end
        cursor = max(cursor, end)
    if cursor < duration_tick:
        rest_cursor = cursor
        while rest_cursor < duration_tick:
            next_bar = next((ms for ms in measure_starts if ms > rest_cursor), duration_tick)
            chunk_end = min(duration_tick, next_bar)
            if chunk_end > rest_cursor:
                rests.append({
                    "startTick": rest_cursor,
                    "durationTick": chunk_end - rest_cursor,
                    "hand": hand,
                    "voice": voice,
                    "staff": staff,
                })
            rest_cursor = chunk_end
    return rests


def pack_to_score(
    *,
    song_id: str,
    prefix: str,
    title: str,
    artist: str,
    tonic: str,
    mode: str,
    prefer_flats: bool,
    bpm: float,
    mood: str,
    motif: str,
    notes_raw: list[dict],
    total_measures: int | None = None,
    highlight_range: tuple[int, int] | None = None,
) -> dict:
    # Deduplicate same-MIDI same-startTick and truncate same-MIDI overlaps
    by_midi: dict[int, list] = {}
    for n in notes_raw:
        by_midi.setdefault(n["midi"], []).append(n)
    cleaned = []
    for lst in by_midi.values():
        lst.sort(key=lambda x: (x["startTick"], -x["durationTick"]))
        uniq = []
        for cur in lst:
            if uniq and cur["startTick"] == uniq[-1]["startTick"]:
                continue
            uniq.append(cur)
        for i, cur in enumerate(uniq):
            nxt = uniq[i + 1] if i + 1 < len(uniq) else None
            if nxt and cur["startTick"] + cur["durationTick"] > nxt["startTick"]:
                cur["durationTick"] = dur_q(max(GRID, nxt["startTick"] - cur["startTick"]))
            cleaned.append(cur)

    cleaned.sort(key=lambda x: (x["startTick"], x["midi"]))
    if total_measures is not None:
        duration_tick = total_measures * BAR_TICKS
        for n in cleaned:
            if n["startTick"] >= duration_tick:
                raise ValueError(f"{song_id}: note startTick {n['startTick']} >= durationTick {duration_tick}")
            if n["startTick"] + n["durationTick"] > duration_tick:
                n["durationTick"] = dur_q(duration_tick - n["startTick"])
    else:
        last_end = max(n["startTick"] + n["durationTick"] for n in cleaned)
        duration_tick = ((last_end + BAR_TICKS - 1) // BAR_TICKS) * BAR_TICKS

    measure_starts = list(range(0, duration_tick, BAR_TICKS))

    final_notes = []
    final_rests = []
    note_i = rest_i = chord_i = 0

    for hand, staff in (("left", "bass"), ("right", "treble")):
        hand_notes = [n for n in cleaned if n["hand"] == hand]
        groups: dict[int, list] = {}
        for n in hand_notes:
            groups.setdefault(n["startTick"], []).append(n)
        packed = []
        for start, bucket in sorted(groups.items()):
            by_dur: dict[int, list] = {}
            for item in bucket:
                by_dur.setdefault(item["durationTick"], []).append(item)
            entries = sorted(by_dur.items())
            if len(entries) <= 2:
                for dur, items in entries:
                    packed.append({"startTick": start, "durationTick": dur, "items": items})
            else:
                packed.append({"startTick": start, "durationTick": entries[0][0], "items": bucket})

        voices: list[dict] = [{"endTick": 0, "events": []}]
        for group in packed:
            chosen = next((v for v in voices if v["endTick"] <= group["startTick"]), None)
            if chosen is None and len(voices) < 2:
                chosen = {"endTick": 0, "events": []}
                voices.append(chosen)
            if chosen is None:
                chosen = min(voices, key=lambda v: v["endTick"])
                prev = chosen["events"][-1] if chosen["events"] else None
                if prev and prev["startTick"] < group["startTick"]:
                    prev["durationTick"] = max(GRID, group["startTick"] - prev["startTick"])
                    chosen["endTick"] = prev["startTick"] + prev["durationTick"]
                elif prev:
                    prev["items"].extend(group["items"])
                    prev["durationTick"] = min(prev["durationTick"], group["durationTick"])
                    chosen["endTick"] = prev["startTick"] + prev["durationTick"]
                    continue
            bounded = min(group["durationTick"], max(GRID, duration_tick - group["startTick"]))
            g = {"startTick": group["startTick"], "durationTick": bounded, "items": group["items"]}
            chosen["events"].append(g)
            chosen["endTick"] = g["startTick"] + g["durationTick"]

        for v_idx, bucket in enumerate(voices):
            voice = v_idx + 1
            occupied = []
            for group in bucket["events"]:
                unique = {}
                for item in group["items"]:
                    unique.setdefault(item["midi"], item)
                items = sorted(unique.values(), key=lambda x: x["midi"])
                chord_id = None
                if len(items) > 1:
                    chord_i += 1
                    chord_id = f"{prefix}-c-{chord_i:04d}"
                for item in items:
                    note_i += 1
                    rec = {
                        "noteId": f"{prefix}-n-{note_i:04d}",
                        "midi": item["midi"],
                        "spelledPitch": spelled_from_midi(item["midi"], prefer_flats),
                        "startTick": group["startTick"],
                        "durationTick": group["durationTick"],
                        "hand": hand,
                        "voice": voice,
                        "staff": staff,
                        "velocity": min(127, max(1, item["velocity"])),
                    }
                    if chord_id:
                        rec["chordId"] = chord_id
                    final_notes.append(rec)
                occupied.append((group["startTick"], group["startTick"] + group["durationTick"]))
            for rest in emit_rests(hand, staff, voice, occupied, measure_starts, duration_tick):
                rest_i += 1
                final_rests.append({"restId": f"{prefix}-r-{rest_i:04d}", **rest})

    final_notes.sort(key=lambda n: (n["startTick"], n["midi"], n["noteId"]))
    final_rests.sort(key=lambda r: (r["startTick"], r["restId"]))

    n_meas = len(measure_starts)
    opening_end = min(8, n_meas)
    if highlight_range is not None:
        hl_start, hl_end = highlight_range
    else:
        hl_start = min(max(1, n_meas // 3), n_meas)
        hl_end = min(hl_start + 15, n_meas)

    clips = [
        {
            "id": f"{song_id}-opening",
            "sourceScoreId": song_id,
            "title": f"开篇乐段（第 1–{opening_end} 小节）",
            "startTick": 0,
            "endTick": measure_starts[opening_end] if opening_end < n_meas else duration_tick,
            "startMeasure": 1,
            "endMeasure": opening_end,
        },
        {
            "id": f"{song_id}-highlight",
            "sourceScoreId": song_id,
            "title": f"核心段落（第 {hl_start}–{hl_end} 小节）",
            "startTick": measure_starts[hl_start - 1],
            "endTick": measure_starts[hl_end] if hl_end < n_meas else duration_tick,
            "startMeasure": hl_start,
            "endMeasure": hl_end,
        },
    ]

    bpm_val = round(bpm, 1) if not float(bpm).is_integer() else int(bpm)
    return {
        "schemaVersion": 1,
        "id": song_id,
        "title": title,
        "artist": artist,
        "contentStatus": "published",
        "provenanceFile": f"songs/{song_id}.provenance.json",
        "ppq": PPQ,
        "durationTick": duration_tick,
        "measureStarts": measure_starts,
        "keySignatures": [{"tick": 0, "tonic": tonic, "mode": mode}],
        "timeSignatures": [{"tick": 0, "numerator": 4, "denominator": 4}],
        "tempoMap": [{"tick": 0, "bpm": bpm_val}],
        "style": {"mood": mood, "motif": motif},
        "notes": final_notes,
        "rests": final_rests,
        "pedalEvents": [],
        "clips": clips,
    }


def jiqin_to_notes_raw(json_path: Path, bpm: float) -> list[dict]:
    data = json.loads(json_path.read_text(encoding="utf-8"))["data"]
    events = data["events"]
    notes_raw = []
    for e in events:
        midi = min(108, max(21, parse_note_name(e["note"])))
        t_start = float(e["time"])
        t_end = t_start + float(e["duration"])
        start_tick = q(round(t_start * bpm / 60.0 * PPQ))
        end_tick = q(round(t_end * bpm / 60.0 * PPQ))
        dur_tick = dur_q(end_tick - start_tick)
        hand = e.get("hand") or ("right" if midi >= 60 else "left")
        vel = max(1, min(127, round(float(e.get("velocity", 0.71)) * 127)))
        notes_raw.append({
            "midi": midi,
            "startTick": start_tick,
            "durationTick": dur_tick,
            "hand": hand,
            "velocity": vel,
        })
    return notes_raw


def build_bet_on_me_notes() -> list[dict]:
    notes_raw = []

    def add(bar: int, beat: float, dur: float, pitch: str | list[str], hand: str, vel: int = 84):
        assert 0.0 <= beat < 4.0, f"Bet On Me bar {bar} beat {beat} out of range"
        assert dur > 0 and beat + dur <= 4.0 + 1e-6, f"Bet On Me bar {bar} beat {beat}+{dur} > 4.0"
        start_tick = round(((bar - 1) * 4.0 + beat) * PPQ)
        dur_tick = dur_q(round(dur * PPQ))
        pitches = pitch if isinstance(pitch, list) else [pitch]
        for p in pitches:
            notes_raw.append({
                "midi": parse_note_name(p),
                "startTick": start_tick,
                "durationTick": dur_tick,
                "hand": hand,
                "velocity": vel,
            })

    # Left hand patterns
    def lh_e_arp(b: int):
        add(b, 0, 0.25, "E2", "left"); add(b, 0.25, 0.25, "B2", "left")
        add(b, 0.5, 0.25, "E3", "left"); add(b, 0.75, 0.25, "B3", "left")
        add(b, 1.0, 1.0, "E4", "left"); add(b, 2.0, 1.0, ["D#3", "D#4"], "left")
        add(b, 3.0, 1.0, ["G3", "G4"], "left")

    def lh_e_arp_dot(b: int):
        add(b, 0, 0.25, "E2", "left"); add(b, 0.25, 0.25, "B2", "left")
        add(b, 0.5, 0.25, "E3", "left"); add(b, 0.75, 0.25, "B3", "left")
        add(b, 1.0, 1.0, "E4", "left"); add(b, 2.0, 0.75, ["D#3", "D#4"], "left")
        add(b, 2.75, 0.25, "D#3", "left"); add(b, 3.0, 1.0, ["G3", "G4"], "left")

    def lh_e_arp6(b: int):
        add(b, 0, 0.25, "E2", "left"); add(b, 0.25, 0.25, "B2", "left")
        add(b, 0.5, 0.25, "E3", "left"); add(b, 0.75, 0.25, "G#3", "left")
        add(b, 1.0, 0.5, "B3", "left"); add(b, 1.5, 0.5, "E4", "left")
        add(b, 2.0, 0.75, ["D#3", "D#4"], "left"); add(b, 2.75, 0.25, "D#3", "left")
        add(b, 3.0, 1.0, ["G3", "G4"], "left")

    def lh_gs_arp(b: int):
        add(b, 0, 0.25, "G#2", "left"); add(b, 0.25, 0.25, "G#3", "left")
        add(b, 0.5, 0.25, "B3", "left"); add(b, 0.75, 1.25, "F#4", "left")
        add(b, 2.0, 1.0, ["B2", "B3"], "left"); add(b, 3.0, 1.0, ["F#3", "F#4"], "left")

    def lh_gs_arp_dot(b: int):
        add(b, 0, 0.25, "G#2", "left"); add(b, 0.25, 0.25, "G#3", "left")
        add(b, 0.5, 0.25, "B3", "left"); add(b, 0.75, 1.25, "F#4", "left")
        add(b, 2.0, 0.75, ["B2", "B3"], "left"); add(b, 2.75, 0.25, "B2", "left")
        add(b, 3.0, 1.0, ["F#3", "F#4"], "left")

    def lh_chord_gs(b: int):
        for bt in (0.0, 0.5, 1.0, 1.5):
            add(b, bt, 0.5, ["G#3", "D#4"], "left")
        add(b, 2.0, 0.75, ["G#3", "D#4"], "left"); add(b, 2.75, 0.25, "B2", "left")
        add(b, 3.0, 1.0, ["F#3", "F#4"], "left")

    def lh_stride_e(b: int):
        add(b, 0, 0.75, "E3", "left"); add(b, 0.75, 0.75, ["B3", "E4"], "left")
        add(b, 1.5, 0.5, ["B3", "E4"], "left"); add(b, 2.0, 0.75, ["D#3", "D#4"], "left")
        add(b, 2.75, 0.25, "D#3", "left"); add(b, 3.0, 1.0, ["G3", "G4"], "left")

    def lh_stride_gs(b: int):
        add(b, 0, 0.75, "G#2", "left"); add(b, 0.75, 0.75, ["G#3", "B3"], "left")
        add(b, 1.5, 0.5, ["G#3", "B3"], "left"); add(b, 2.0, 0.75, ["B2", "B3"], "left")
        add(b, 2.75, 0.25, "B2", "left"); add(b, 3.0, 1.0, ["F#3", "F#4"], "left")

    def lh_stride_gs_b(b: int):
        add(b, 0, 0.75, "G#2", "left"); add(b, 0.75, 0.75, ["D#3", "B3"], "left")
        add(b, 1.5, 0.5, ["D#3", "B3"], "left"); add(b, 2.0, 0.75, ["B2", "B3"], "left")
        add(b, 2.75, 0.25, "B2", "left"); add(b, 3.0, 1.0, ["F#3", "F#4"], "left")

    for b in (2, 4): lh_e_arp(b)
    for b in (14, 18): lh_e_arp_dot(b)
    for b in (16, 20, 22, 24, 30, 32, 34, 36): lh_e_arp6(b)
    lh_gs_arp(3)
    for b in (15, 19, 21, 23, 25, 31, 33, 35): lh_gs_arp_dot(b)
    for b in (5, 17, 37): lh_chord_gs(b)
    for b in (6, 8, 10, 12, 26, 28): lh_stride_e(b)
    for b in (7, 9, 11, 13): lh_stride_gs(b)
    for b in (27, 29): lh_stride_gs_b(b)

    # Right hand patterns
    def rh_hook(b: int):
        add(b, 0, 0.25, "C#5", "right"); add(b, 0.25, 0.25, "C#5", "right")
        add(b, 0.5, 1.0, "D#5", "right"); add(b, 1.5, 0.25, "B4", "right")
        add(b, 1.75, 0.25, "B4", "right")
        for i in range(4): add(b, 2.0 + i * 0.25, 0.25, "D#5", "right")
        for i, p in enumerate(["C#5", "B4", "C#5", "B4"]): add(b, 3.0 + i * 0.25, 0.25, p, "right")

    def rh_hook_b(b: int):
        add(b, 0, 0.25, "C#5", "right"); add(b, 0.25, 0.25, "B4", "right")
        add(b, 0.5, 1.0, "B4", "right"); add(b, 1.5, 0.25, "B4", "right")
        add(b, 1.75, 0.25, "B4", "right")
        for i in range(4): add(b, 2.0 + i * 0.25, 0.25, "D#5", "right")
        for i, p in enumerate(["C#5", "B4", "C#5", "B4"]): add(b, 3.0 + i * 0.25, 0.25, p, "right")

    add(1, 3.5, 0.25, "C#5", "right"); add(1, 3.75, 0.25, "B4", "right")
    for b in (2, 3, 14, 15, 18, 19, 34, 35): rh_hook(b)
    for b in (4, 16, 36): rh_hook_b(b)

    add(5, 0, 0.5, "B4", "right"); add(5, 0.5, 0.5, "B4", "right"); add(5, 1.0, 0.5, "B4", "right")
    add(5, 1.5, 0.125, "C#5", "right"); add(5, 1.625, 0.375, "B4", "right"); add(5, 2.0, 1.0, "B4", "right")
    add(5, 3.0, 0.375, "E5", "right"); add(5, 3.375, 0.375, "D#5", "right"); add(5, 3.75, 0.25, "C#5", "right")

    add(6, 0, 0.5, "C#5", "right"); add(6, 0.5, 2.25, "B4", "right"); add(6, 2.75, 0.25, "G#4", "right")
    add(6, 3.0, 0.375, "G4", "right"); add(6, 3.375, 0.375, "B4", "right"); add(6, 3.75, 0.25, "C#5", "right")

    add(7, 0, 3.0, "D#5", "right"); add(7, 3.0, 0.375, "E5", "right")
    add(7, 3.375, 0.375, "D#5", "right"); add(7, 3.75, 0.25, "C#5", "right")

    add(8, 0, 0.5, "C#5", "right"); add(8, 0.5, 1.0, "B4", "right"); add(8, 1.5, 0.5, "D#5", "right")
    add(8, 2.0, 0.75, "C#5", "right"); add(8, 2.75, 0.25, "G#4", "right")
    add(8, 3.0, 0.375, "G4", "right"); add(8, 3.375, 0.375, "B4", "right"); add(8, 3.75, 0.25, "C#5", "right")

    add(9, 0, 3.0, "D#5", "right")
    for i, p in enumerate(["B4", "G#4", "B4", "G#4"]): add(9, 3.0 + i * 0.25, 0.25, p, "right")

    for b in (10, 26, 28):
        add(b, 0, 0.5, "C#5", "right"); add(b, 0.5, 0.5, "G#4", "right")
        add(b, 1.0, 0.25, "B4", "right"); add(b, 1.25, 0.25, "G#4", "right"); add(b, 1.5, 0.5, "B4", "right")
        add(b, 2.0, 0.5, "C#5", "right"); add(b, 2.5, 0.5, "G#4", "right")
        add(b, 3.0, 0.25, "B4", "right"); add(b, 3.25, 0.25, "G#4", "right"); add(b, 3.5, 0.5, "B4", "right")

    for b in (11, 27):
        add(b, 0, 0.5, "C#5", "right"); add(b, 0.5, 0.5, "G#4", "right")
        add(b, 1.0, 0.25, "G#4", "right"); add(b, 1.25, 0.25, "G#4", "right")
        add(b, 1.5, 0.25, "A#4", "right"); add(b, 1.75, 0.25, "A#4", "right"); add(b, 2.0, 2.0, "B4", "right")

    add(12, 0, 0.5, "C#5", "right"); add(12, 0.5, 0.5, "G#4", "right")
    add(12, 1.0, 0.25, "B4", "right"); add(12, 1.25, 0.25, "G#4", "right"); add(12, 1.5, 0.5, "B4", "right")
    add(12, 2.0, 0.5, "C#5", "right"); add(12, 2.5, 0.5, "G#4", "right")
    for i, p in enumerate(["B4", "G#4", "B4", "G#4"]): add(12, 3.0 + i * 0.25, 0.25, p, "right")

    for b in (13, 29):
        add(b, 0, 0.5, "C#5", "right"); add(b, 0.5, 0.5, "G#4", "right")
        add(b, 1.0, 0.25, "G#4", "right"); add(b, 1.25, 0.25, "G#4", "right")
        add(b, 1.5, 0.5, "A#4", "right"); add(b, 2.0, 1.5, "B4", "right")
        add(b, 3.5, 0.25, "C#5", "right"); add(b, 3.75, 0.25, "B4", "right")

    add(17, 0, 0.5, "B4", "right"); add(17, 0.5, 0.5, "B4", "right"); add(17, 1.0, 0.5, "B4", "right")
    add(17, 1.5, 0.125, "C#5", "right"); add(17, 1.625, 0.375, "B4", "right"); add(17, 2.0, 1.5, "B4", "right")
    add(17, 3.5, 0.25, "C#5", "right"); add(17, 3.75, 0.25, "B4", "right")

    add(20, 0, 0.25, "C#5", "right"); add(20, 0.25, 0.25, "B4", "right"); add(20, 0.5, 1.0, "B4", "right")
    add(20, 1.5, 0.25, "B4", "right"); add(20, 1.75, 0.25, "B4", "right")
    for i, p in enumerate(["D#5", "E5", "D#5", "C#5", "D#5", "C#5", "B4", "G#4"]):
        add(20, 2.0 + i * 0.25, 0.25, p, "right")

    add(21, 0, 0.5, "B4", "right"); add(21, 0.5, 0.5, "B4", "right"); add(21, 1.0, 0.5, "B4", "right")
    add(21, 1.5, 0.125, "C#5", "right"); add(21, 1.625, 0.375, "B4", "right")
    add(21, 2.0, 0.75, "B4", "right"); add(21, 2.75, 0.25, "B4", "right")
    add(21, 3.0, 0.375, "E5", "right"); add(21, 3.375, 0.375, "D#5", "right"); add(21, 3.75, 0.25, "C#5", "right")

    add(22, 0, 0.5, "C#5", "right"); add(22, 0.5, 2.25, "B4", "right"); add(22, 2.75, 0.25, "G#4", "right")
    add(22, 3.0, 0.375, "G4", "right"); add(22, 3.375, 0.375, "B4", "right"); add(22, 3.75, 0.25, "C#5", "right")

    add(23, 0, 2.0, "D#5", "right"); add(23, 2.75, 0.25, "B4", "right")
    add(23, 3.0, 0.375, "E5", "right"); add(23, 3.375, 0.375, "D#5", "right"); add(23, 3.75, 0.25, "C#5", "right")

    add(24, 0, 0.5, "C#5", "right"); add(24, 0.5, 0.5, "D#5", "right"); add(24, 1.0, 1.75, "B4", "right")
    add(24, 2.75, 0.25, "G#4", "right"); add(24, 3.0, 0.375, "G4", "right")
    add(24, 3.375, 0.375, "B4", "right"); add(24, 3.75, 0.25, "C#5", "right")

    add(25, 0, 0.375, ["G#4", "D#5"], "right"); add(25, 0.375, 0.375, ["C#5", "F#5"], "right")
    add(25, 0.75, 0.25, ["D#5", "G#5"], "right"); add(25, 1.0, 0.375, ["F#5", "B5"], "right")
    add(25, 1.375, 0.375, ["G#5", "C#6"], "right"); add(25, 1.75, 1.25, ["A#5", "D#6"], "right")
    for i, p in enumerate(["B4", "G#4", "B4", "G#4"]): add(25, 3.0 + i * 0.25, 0.25, p, "right")

    for i, (bt, d, p) in enumerate([
        (0, 0.25, "C#5"), (0.25, 0.25, "C#5"), (0.5, 0.25, "B4"), (0.75, 0.25, "B4"),
        (1.0, 0.25, "C#5"), (1.25, 0.25, "C#5"), (1.5, 0.5, "D#5"), (2.0, 0.25, "B4"),
        (2.25, 0.25, "A#4"), (2.5, 0.5, "B4"), (3.0, 0.25, "B4"), (3.25, 0.25, "C#5"),
        (3.5, 0.25, "B4"), (3.75, 0.25, "B4"),
    ]):
        add(30, bt, d, p, "right")

    for bt, d, p in [
        (0, 0.25, "C#5"), (0.25, 0.25, "C#5"), (0.5, 0.25, "D#5"), (0.75, 0.25, "G#4"),
        (1.0, 0.375, "G#4"), (1.375, 0.125, "G#4"), (1.5, 0.25, "G#4"), (1.75, 0.25, "G#4"),
        (2.0, 0.375, "G#4"), (2.375, 0.375, "G#4"), (2.75, 1.25, "B4"),
    ]:
        add(31, bt, d, p, "right")

    for bt, d, p in [
        (0, 0.375, "G#5"), (0.375, 0.125, "G#5"), (0.5, 0.25, "G#5"), (0.75, 0.25, "G#5"),
        (1.0, 0.25, "G#5"), (1.25, 0.25, "G#5"), (1.5, 0.25, "G#5"), (1.75, 0.5, "D#5"),
        (2.25, 0.125, "G5"), (2.375, 0.125, "G5"), (2.5, 0.25, "G#5"), (2.75, 0.25, "F#5"),
        (3.0, 0.375, "G#5"), (3.375, 0.125, "G#5"), (3.5, 0.25, "F#5"), (3.75, 0.25, "G#5"),
    ]:
        add(32, bt, d, p, "right")

    for bt, d, p in [
        (0, 0.5, "G#5"), (0.5, 0.25, "G#5"), (0.75, 0.25, "F#5"), (1.0, 0.25, "F#5"),
        (1.25, 0.25, "G#5"), (1.5, 0.5, "B4"), (2.0, 0.25, "F#5"), (2.25, 0.25, "F#5"),
        (2.5, 0.25, "F#5"), (2.75, 0.25, "F#5"), (3.0, 0.25, "F#5"), (3.25, 0.25, "D#5"),
        (3.5, 0.25, "C#5"), (3.75, 0.25, "B4"),
    ]:
        add(33, bt, d, p, "right")

    add(37, 0, 0.5, "B4", "right"); add(37, 0.5, 0.5, "B4", "right"); add(37, 1.0, 0.5, "B4", "right")
    add(37, 1.5, 0.125, "C#5", "right"); add(37, 1.625, 0.375, "B4", "right"); add(37, 2.0, 2.0, "B4", "right")

    return notes_raw


def build_how_long_notes() -> list[dict]:
    # Build written measures 1..80, then unfold D.S. al Fine (m80 -> mm25..64) = 120 measures
    written_lh: dict[int, list[tuple[str | list[str], float, float]]] = {}
    written_rh: dict[int, list[tuple[str | list[str], float, float]]] = {}

    def b_long(n: str): return [(n, 0.0, 3.0), (n, 3.0, 1.0)]
    def b_turn(): return [("B2", 0.0, 1.5), ("B2", 1.5, 1.5), ("C3", 3.0, 1.0)]
    def b_walk(): return [("G#2", 0.0, 1.0), ("A#2", 1.0, 1.0), ("C3", 2.0, 1.0), ("G#2", 3.0, 1.0)]
    def b_half(n: str): return [(n, 0.0, 2.0), (n, 2.0, 2.0)]
    def b_oct(n1: str, n2: str): return [([n1, n2], 0.0, 4.0)]

    def fill_8bar_bass(start_bar: int):
        written_lh[start_bar + 0] = b_long("C#3")
        written_lh[start_bar + 1] = b_long("B2")
        written_lh[start_bar + 2] = b_long("A2")
        written_lh[start_bar + 3] = b_turn()
        written_lh[start_bar + 4] = b_long("C#3")
        written_lh[start_bar + 5] = b_long("B2")
        written_lh[start_bar + 6] = b_long("A2")
        written_lh[start_bar + 7] = b_walk()

    # mm 1..8 Intro
    fill_8bar_bass(1)

    # mm 9..16 & 17..24 Verse 1
    for start_b in (9, 17):
        fill_8bar_bass(start_b)
        written_rh[start_b + 0] = [("F#4", 1.0, 0.5), ("G#4", 1.5, 0.5), ("G#4", 2.0, 0.5), ("F#4", 2.5, 0.5)]
        written_rh[start_b + 1] = [("E4", 1.0, 0.5), ("F#4", 1.5, 0.5), ("F#4", 2.0, 0.5), ("E4", 2.5, 0.5)]
        written_rh[start_b + 2] = [("E4", 1.0, 0.5), ("E4", 1.5, 1.0), ("D#4", 2.5, 0.5), ("D#4", 3.0, 0.5), ("D#4", 3.5, 0.5)]
        written_rh[start_b + 3] = [("E4", 0.0, 1.0), ("C#4", 1.0, 1.0), ("C#4", 2.0, 2.0)]
        written_rh[start_b + 4] = [("C#4", 0.0, 1.0), ("D#4", 1.0, 1.0), ("E4", 2.0, 1.0), ("F#4", 3.0, 1.0)]
        written_rh[start_b + 5] = [("G#4", 0.0, 1.0), ("B4", 1.0, 1.0), ("C#5", 2.0, 1.0), ("B4", 3.0, 1.0)]
        written_rh[start_b + 6] = [("F#4", 0.0, 4.0)]

    # mm 25..40 Chorus 1
    for b, n in [
        (25, "F#2"), (26, "F#2"), (27, "G#2"), (28, "G#2"),
        (29, "F#2"), (30, "F#2"), (31, "G#2"), (32, "C#3"),
        (33, "F#2"), (34, "F#2"), (35, "G#2"), (36, "G#2"),
        (37, "A2"), (38, "A2"), (39, "G#2"), (40, "G#2"),
    ]:
        written_lh[b] = b_half(n)

    for off in (0, 8):
        written_rh[25 + off] = [("C#6", 1.0, 2.0), ("G#5", 3.0, 2.0)]
        written_rh[26 + off] = [("C#6", 1.0, 2.0), ("B5", 3.0, 2.0)]
        written_rh[27 + off] = [("A5", 1.0, 2.0), ("G#5", 3.0, 2.0)]
        written_rh[28 + off] = [("F#5", 1.0, 2.0), ("E5", 3.0, 1.0)]
        written_rh[29 + off] = [("E5", 2.0, 0.5), ("F#5", 2.5, 0.5), ("F#5", 3.0, 1.5)]
        written_rh[30 + off] = [("F#5", 0.5, 1.0), ("G#5", 1.5, 1.0), ("A5", 2.5, 1.0), ("G#5", 3.5, 1.0)]
        written_rh[31 + off] = [("A5", 0.5, 0.5), ("G#5", 1.0, 3.0)]
    written_rh[32] = [("C#5", 1.0, 1.0)]
    written_rh[40] = [("G#4", 1.0, 1.5), ("B4", 2.5, 0.5), ("C#5", 3.0, 1.0)]

    # mm 41..56 Post-chorus
    for off in (0, 8):
        for i, n in enumerate(["C#3", "B2", "A2", "B2", "C#3", "B2", "A2", "G#2"]):
            written_lh[41 + off + i] = b_half(n)
        written_rh[41 + off] = [("C#5", 0.0, 2.0), ("C#5", 2.0, 2.0)]
        written_rh[42 + off] = [("D#5", 0.0, 2.0), ("D#5", 2.0, 2.0)]
        written_rh[45 + off] = [("C#5", 0.0, 0.5), ("C#5", 0.5, 0.5), ("C#5", 1.0, 2.0), ("G#5", 3.0, 1.0)]
        written_rh[46 + off] = [("F#5", 0.0, 2.0), ("G#4", 2.0, 1.0), ("B4", 3.0, 1.0)]
        written_rh[47 + off] = [("C#5", 0.0, 0.5), ("C#5", 0.5, 0.5), ("C#5", 1.0, 2.0), ("G#5", 3.0, 1.0)]
        written_rh[48 + off] = [("F#5", 0.0, 2.0), ("E5", 2.0, 0.5), ("D#5", 2.5, 0.5), ("C#5", 3.0, 0.5), ("B4", 3.5, 0.5)]
    written_rh[43] = [("E5", 0.0, 2.0), ("D#5", 2.0, 1.5), ("C#5", 3.5, 0.5)]
    written_rh[44] = [("G#4", 2.0, 1.0), ("B4", 3.0, 1.0)]
    written_rh[51] = [("E5", 0.0, 2.0), ("D#5", 2.0, 1.5), ("C#5", 3.5, 1.0)]
    written_rh[52] = [("B4", 0.5, 0.5), ("G#4", 1.0, 1.0), ("G#4", 2.0, 1.0), ("B4", 3.0, 1.0)]

    # mm 57..64 Pre-Fine
    for i, (n1, n2) in enumerate([
        ("C#3", "C#4"), ("B2", "B3"), ("A2", "A3"), ("B2", "B3"),
        ("C#3", "C#4"), ("B2", "B3"), ("A2", "A3"), ("G#2", "G#3"),
    ]):
        written_lh[57 + i] = b_oct(n1, n2)
    written_rh[57] = [(["G#4", "C#5"], 0.0, 1.0), ("C#5", 1.0, 1.5), ("D#5", 2.5, 0.5), ("E5", 3.0, 1.0)]
    written_rh[58] = [("D#5", 0.0, 1.0), ("C#5", 1.0, 1.0)]
    written_rh[59] = [("G#4", 0.0, 1.0), ("C#5", 1.0, 1.5), ("D#5", 2.5, 0.5), ("C#5", 3.0, 1.0)]
    written_rh[60] = [("G#4", 0.0, 4.0)]
    written_rh[61] = [("G#4", 0.0, 1.0), ("C#5", 1.0, 1.5), ("D#5", 2.5, 0.5), ("E5", 3.0, 1.0)]
    written_rh[62] = [("D#5", 0.0, 1.0), ("C#5", 1.0, 1.0), ("G#4", 2.0, 1.0), ("B4", 3.0, 1.0)]
    written_rh[63] = [("A4", 0.0, 3.0), ("G#4", 3.0, 1.0)]
    written_rh[64] = [("F#4", 0.0, 4.0)]

    # mm 65..80 Verse 2 / Bridge
    fill_8bar_bass(65)
    fill_8bar_bass(73)
    written_rh[65] = [("F#4", 1.0, 0.5), ("G#4", 1.5, 0.5), ("G#4", 2.0, 0.5), ("F#4", 2.5, 0.5)]
    written_rh[66] = [("E4", 0.5, 0.5), ("F#4", 1.0, 1.0), ("F#4", 2.0, 0.5), ("E4", 2.5, 0.5)]
    written_rh[67] = [("E4", 1.0, 0.5), ("E4", 1.5, 1.0), ("D#4", 2.5, 0.5), ("D#4", 3.0, 0.5), ("D#4", 3.5, 0.5)]
    written_rh[68] = [("E4", 0.0, 1.0), ("C#4", 1.0, 1.0), ("C#4", 2.0, 2.0)]
    written_rh[69] = [("C#4", 0.0, 1.0), ("D#4", 1.0, 1.0), ("E4", 2.0, 1.0), ("F#4", 3.0, 1.0)]
    written_rh[70] = [("G#4", 0.0, 1.0), ("B4", 1.0, 1.0), ("C#5", 2.0, 1.0), ("B4", 3.0, 1.0)]
    written_rh[71] = [("F#4", 0.0, 4.0)]
    written_rh[72] = [("G#4", 1.0, 1.0), ("F#4", 2.0, 1.0), ("E4", 3.0, 1.0)]
    written_rh[73] = [("C#4", 0.0, 1.0), ("G#4", 1.0, 1.0), ("G#4", 2.0, 2.0)]
    written_rh[74] = [("G#4", 0.5, 0.5), ("B4", 1.0, 1.0), ("B4", 2.0, 2.0)]
    written_rh[75] = [("F#5", 1.0, 0.5), ("F#5", 1.5, 1.0), ("E5", 2.5, 0.5), ("D#5", 3.0, 1.0)]
    written_rh[76] = [("D#5", 0.0, 2.0), ("C#5", 2.0, 2.0)]
    written_rh[77] = [("G#5", 0.0, 1.0), ("F#5", 1.0, 1.0), ("E5", 2.0, 1.0), ("F#5", 3.0, 1.0)]
    written_rh[78] = [("G#5", 0.0, 1.0), ("F#5", 1.0, 1.0), ("E5", 2.0, 1.0), ("G#5", 3.0, 1.0)]
    written_rh[79] = [("G#5", 0.0, 4.0)]
    written_rh[80] = [("F#5", 0.0, 1.0), ("G#5", 1.0, 0.5), ("F#5", 1.5, 0.5), ("C#5", 2.0, 2.0)]

    # Unfold: mm 1..80 + D.S. al Fine (mm 25..64) = 120 measures
    sequence = list(range(1, 81)) + list(range(25, 65))
    notes_raw = []
    for out_bar_idx, src_bar in enumerate(sequence):
        for hand, store in (("left", written_lh), ("right", written_rh)):
            for pitch, beat, dur in store.get(src_bar, []):
                start_tick = round((out_bar_idx * 4.0 + beat) * PPQ)
                dur_tick = dur_q(round(dur * PPQ))
                pitches = pitch if isinstance(pitch, list) else [pitch]
                for p in pitches:
                    notes_raw.append({
                        "midi": parse_note_name(p),
                        "startTick": start_tick,
                        "durationTick": dur_tick,
                        "hand": hand,
                        "velocity": 76 if hand == "left" else 86,
                    })
    return notes_raw


def main() -> None:
    specs = [
        {
            "id": "follow-confession-night",
            "prefix": "conf",
            "title": "告白之夜",
            "artist": "Ayasa",
            "tonic": "D",
            "mode": "major",
            "prefer_flats": False,
            "bpm": 69,
            "mood": "night",
            "motif": "stars",
            "notes_raw": jiqin_to_notes_raw(FOLLOW_FULL_DIR / "confession_night_vbne7zp3.json", 69.0),
            "total_measures": None,
            "highlight_range": None,
        },
        {
            "id": "follow-bet-on-me",
            "prefix": "betm",
            "title": "Bet On Me",
            "artist": "Walk Off the Earth / D Smoke",
            "tonic": "B",
            "mode": "major",
            "prefer_flats": False,
            "bpm": 76,
            "mood": "dawn",
            "motif": "horizon",
            "notes_raw": build_bet_on_me_notes(),
            "total_measures": 37,
            "highlight_range": (14, 21),
        },
        {
            "id": "follow-how-long",
            "prefix": "howl",
            "title": "How Long",
            "artist": "Charlie Puth",
            "tonic": "E",
            "mode": "major",
            "prefer_flats": False,
            "bpm": 220,
            "mood": "velvet",
            "motif": "bokeh",
            "notes_raw": build_how_long_notes(),
            "total_measures": 120,
            "highlight_range": (25, 40),
        },
        {
            "id": "follow-breathing-pain",
            "prefix": "brea",
            "title": "会呼吸的痛",
            "artist": "梁静茹",
            "tonic": "G",
            "mode": "major",
            "prefer_flats": False,
            "bpm": 120,
            "mood": "rain",
            "motif": "rain",
            "notes_raw": jiqin_to_notes_raw(FOLLOW_FULL_DIR / "breathing_pain_1ldkhwnrz.json", 120.0),
            "total_measures": None,
            "highlight_range": (33, 47),
        },
        {
            "id": "follow-fuji-under-the-mountain",
            "prefix": "fuji",
            "title": "富士山下",
            "artist": "陈奕迅",
            "tonic": "F",
            "mode": "major",
            "prefer_flats": True,
            "bpm": 100,
            "mood": "winter",
            "motif": "snow",
            "notes_raw": jiqin_to_notes_raw(FOLLOW_FULL_DIR / "fuji_heoyfjwx.json", 100.0),
            "total_measures": None,
            "highlight_range": None,
        },
    ]

    for s in specs:
        score = pack_to_score(
            song_id=s["id"],
            prefix=s["prefix"],
            title=s["title"],
            artist=s["artist"],
            tonic=s["tonic"],
            mode=s["mode"],
            prefer_flats=s["prefer_flats"],
            bpm=s["bpm"],
            mood=s["mood"],
            motif=s["motif"],
            notes_raw=s["notes_raw"],
            total_measures=s["total_measures"],
            highlight_range=s["highlight_range"],
        )
        dest = SCORES_DIR / f"{s['id']}.score.json"
        dest.write_text(json.dumps(score, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        bpm = score["tempoMap"][0]["bpm"]
        dur_sec = round(score["durationTick"] / PPQ * 60 / bpm, 2)
        print(f"Wrote {dest.name}: {len(score['measureStarts'])} bars, {len(score['notes'])} notes, {len(score['rests'])} rests, {dur_sec}s")


if __name__ == "__main__":
    main()
