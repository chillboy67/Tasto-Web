#!/usr/bin/env python3
"""Minimal MIDI parser -> follow-events JSON."""
from __future__ import annotations

import json
import struct
from pathlib import Path

SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]


def spelled(midi: int, flats: bool) -> str:
    names = FLAT if flats else SHARP
    return f"{names[midi % 12]}{midi // 12 - 1}"


def read_varlen(data: bytes, i: int) -> tuple[int, int]:
    value = 0
    for _ in range(4):
        b = data[i]
        i += 1
        value = (value << 7) | (b & 0x7F)
        if b < 0x80:
            return value, i
    raise ValueError("bad varlen")


def parse_midi(path: Path) -> dict:
    data = path.read_bytes()
    assert data[:4] == b"MThd"
    header_len = struct.unpack(">I", data[4:8])[0]
    fmt, ntr, div = struct.unpack(">HHH", data[8:14])
    i = 8 + header_len
    tracks = []
    tempos = [(0, 500000)]
    timesigs = [(0, 4, 4)]
    keysigs = []
    while i + 8 <= len(data):
        if data[i:i + 4] != b"MTrk":
            i += 1
            continue
        ln = struct.unpack(">I", data[i + 4:i + 8])[0]
        chunk = data[i + 8:i + 8 + ln]
        i += 8 + ln
        t = 0
        j = 0
        prev = None
        name = ""
        open_notes: dict[tuple[int, int], list[tuple[int, int]]] = {}
        notes = []
        while j < len(chunk):
            delta, j = read_varlen(chunk, j)
            t += delta
            if j >= len(chunk):
                break
            status = chunk[j]
            if status < 0x80:
                st = prev
            else:
                st = status
                j += 1
                prev = st
            hi = st & 0xF0
            if hi in (0x80, 0x90, 0xA0, 0xB0, 0xE0):
                a, b = chunk[j], chunk[j + 1]
                j += 2
                ch = st & 0x0F
                if ch == 9:
                    continue
                if hi == 0x90 and b > 0:
                    open_notes.setdefault((ch, a), []).append((t, b))
                elif hi in (0x80, 0x90):
                    stack = open_notes.get((ch, a))
                    if stack:
                        start, vel = stack.pop(0)
                        notes.append({"midi": a, "start_tick": start, "end_tick": t, "velocity": vel, "channel": ch})
            elif hi in (0xC0, 0xD0):
                j += 1
            elif st == 0xFF:
                meta = chunk[j]
                j += 1
                ln2, j = read_varlen(chunk, j)
                payload = chunk[j:j + ln2]
                j += ln2
                if meta == 0x51 and len(payload) == 3:
                    us = (payload[0] << 16) | (payload[1] << 8) | payload[2]
                    tempos.append((t, us))
                elif meta == 0x58 and len(payload) >= 2:
                    timesigs.append((t, payload[0], 2 ** payload[1]))
                elif meta == 0x59 and len(payload) >= 2:
                    fifths = payload[0] - 256 if payload[0] > 127 else payload[0]
                    keysigs.append((t, fifths, payload[1]))
                elif meta == 0x03:
                    name = payload.decode("latin1", "replace")
            elif st in (0xF0, 0xF7):
                ln2, j = read_varlen(chunk, j)
                j += ln2
        tracks.append({"name": name, "notes": notes})
    return {
        "fmt": fmt, "tpb": div, "tracks": tracks,
        "tempos": tempos, "timesigs": timesigs, "keysigs": keysigs,
    }


def ticks_to_seconds(tick: int, tempos: list[tuple[int, int]], tpb: int) -> float:
    seconds = 0.0
    last_tick = 0
    us = tempos[0][1]
    for t, next_us in tempos[1:]:
        if t >= tick:
            break
        seconds += (t - last_tick) * us / 1_000_000 / tpb
        last_tick = t
        us = next_us
    seconds += (tick - last_tick) * us / 1_000_000 / tpb
    return seconds


def to_events(parsed: dict, split_midi: int = 60, flats: bool = True) -> list[dict]:
    tpb = parsed["tpb"]
    tempos = parsed["tempos"]
    events = []
    named = [tr for tr in parsed["tracks"] if tr["notes"]]
    use_names = False
    hands = []
    if len(named) == 2:
        n0, n1 = named[0]["name"].lower(), named[1]["name"].lower()
        if "right" in n0 or "left" in n1:
            hands = ["right", "left"]
            use_names = True
        elif "left" in n0 or "right" in n1:
            hands = ["left", "right"]
            use_names = True
        else:
            avg0 = sum(n["midi"] for n in named[0]["notes"]) / len(named[0]["notes"])
            avg1 = sum(n["midi"] for n in named[1]["notes"]) / len(named[1]["notes"])
            if avg0 >= avg1:
                hands = ["right", "left"]
            else:
                hands = ["left", "right"]
            use_names = True
    for idx, tr in enumerate(named):
        for n in tr["notes"]:
            if n["end_tick"] <= n["start_tick"]:
                continue
            hand = hands[idx] if use_names else ("right" if n["midi"] >= split_midi else "left")
            events.append({
                "hand": hand,
                "note": spelled(n["midi"], flats),
                "midi": n["midi"],
                "start": ticks_to_seconds(n["start_tick"], tempos, tpb),
                "end": ticks_to_seconds(n["end_tick"], tempos, tpb),
                "velocity": n["velocity"],
            })
    events.sort(key=lambda e: (e["start"], e["midi"]))
    return events


def main() -> None:
    jobs = [
        {
            "src": Path("/Users/lukas/Documents/音乐/蒲公英的约定 钢琴跟练/来源/公开MIDI/蒲公英的约定.mid"),
            "out": Path("/tmp/dandelion_full_events.json"),
            "flats": False,
        }
    ]
    for job in jobs:
        parsed = parse_midi(job["src"])
        events = to_events(parsed, flats=job["flats"])
        zero_tempos = [us for t, us in parsed["tempos"] if t == 0]
        bpm = round(60_000_000 / (zero_tempos[-1] if zero_tempos else parsed["tempos"][0][1]), 2)
        summary = {
            "source": job["src"].name,
            "bpm": bpm,
            "tpb": parsed["tpb"],
            "tracks": [(tr["name"], len(tr["notes"])) for tr in parsed["tracks"]],
            "note_count": len(events),
            "duration": events[-1]["end"] if events else 0,
            "events": events,
        }
        job["out"].write_text(json.dumps(summary, ensure_ascii=False), encoding="utf-8")
        print(job["src"].name, "notes", len(events), "dur", round(summary["duration"], 2), "bpm", bpm, "tracks", summary["tracks"])


if __name__ == "__main__":
    main()
