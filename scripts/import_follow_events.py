#!/usr/bin/env python3
"""Convert piano-follow events.json into Schema v1 ScoreModel files."""
from __future__ import annotations

import json
import math
from pathlib import Path

PPQ = 480
GRID = 60
SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]
NOTE_TO_PC = {
    "C": 0, "C#": 1, "DB": 1, "D": 2, "D#": 3, "EB": 3, "E": 4, "FB": 4,
    "F": 5, "E#": 5, "F#": 6, "GB": 6, "G": 7, "G#": 8, "AB": 8, "A": 9,
    "A#": 10, "BB": 10, "B": 11, "CB": 11, "B#": 0,
}
KEY_MAP = {
    "C": ("C", "major", False),
    "G": ("G", "major", False),
    "D": ("D", "major", False),
    "A": ("A", "major", False),
    "E": ("E", "major", False),
    "B": ("B", "major", False),
    "F#": ("F#", "major", False),
    "F": ("F", "major", True),
    "Bb": ("Bb", "major", True),
    "Eb": ("Eb", "major", True),
    "Ab": ("Ab", "major", True),
    "Db": ("Db", "major", True),
    "Am": ("A", "minor", False),
    "Bm": ("B", "minor", False),
}


def q(tick: int) -> int:
    return max(0, round(tick / GRID) * GRID)


def dur_q(duration: int) -> int:
    return max(GRID, round(duration / GRID) * GRID)


def parse_note_name(name: str) -> tuple[int, str]:
    raw = name.strip().replace("♯", "#").replace("♭", "b")
    i = 1
    if len(raw) > 1 and raw[1] in "#b":
        i = 2
    letter = raw[:i]
    octave = int(raw[i:])
    key = letter.upper()
    if key.endswith("B") and len(key) == 2 and key[0] != "B":
        key = key[0] + "B"
    if key not in NOTE_TO_PC:
        raise ValueError(f"unknown pitch {name!r}")
    midi = (octave + 1) * 12 + NOTE_TO_PC[key]
    return midi, raw


def spelled_from_midi(midi: int, prefer_flats: bool) -> str:
    names = FLAT if prefer_flats else SHARP
    return f"{names[midi % 12]}{midi // 12 - 1}"


def load_events(path: Path) -> list[dict]:
    data = json.loads(path.read_text())
    if isinstance(data, list):
        return data
    if isinstance(data, dict) and isinstance(data.get("events"), list):
        return data["events"]
    raise ValueError(f"unrecognized events format: {path}")


def clean_neighbors(events: list[dict]) -> list[dict]:
    ev = [e for e in events if float(e.get("end", 0) - e.get("start", 0)) >= 0.05]
    ev.sort(key=lambda e: (e["start"], e.get("midi", 0)))
    keep = [True] * len(ev)
    for i, e in enumerate(ev):
        if not keep[i]:
            continue
        midi = int(e.get("midi") or 0)
        for j in range(i + 1, min(i + 12, len(ev))):
            o = ev[j]
            if float(o["start"]) - float(e["start"]) > 0.08:
                break
            omidi = int(o.get("midi") or 0)
            if abs(omidi - midi) != 1:
                continue
            de = float(e["end"]) - float(e["start"])
            do = float(o["end"]) - float(o["start"])
            if do > de + 0.02:
                keep[i] = False
            else:
                keep[j] = False
    return [e for e, k in zip(ev, keep) if k]


def parse_time_signature(value: str) -> tuple[int, int]:
    num, den = value.split("/")
    return int(num), int(den)


def parse_key(value: str) -> tuple[str, str, bool]:
    tonic = value.replace("1=", "").strip() or "C"
    return KEY_MAP.get(tonic, ("C", "major", False))


def emit_score(spec: dict) -> dict:
    events = load_events(Path(spec["events"]))
    if spec.get("clean_neighbors"):
        events = clean_neighbors(events)
    bpm = float(spec["bpm"])
    numerator, denominator = parse_time_signature(spec["time_signature"])
    tonic, mode, prefer_flats = parse_key(spec["key"])
    beat_seconds = 60.0 / bpm
    bar_beats = numerator * (4 / denominator)
    t0 = min(float(e["start"]) for e in events)

    notes_raw = []
    for e in events:
        name = e.get("note") or e.get("pitch")
        if not name:
            continue
        midi = e.get("midi")
        spelled = None
        if midi is None:
            midi, spelled = parse_note_name(str(name))
        else:
            midi = int(midi)
            spelled = str(name)
        midi = min(108, max(21, midi))
        start_s = float(e["start"]) - t0
        end_s = float(e.get("end") or (e["start"] + beat_seconds / 2)) - t0
        if end_s <= start_s:
            end_s = start_s + beat_seconds / 4
        start = q(round(start_s / beat_seconds * PPQ))
        duration = dur_q(q(round(end_s / beat_seconds * PPQ)) - start)
        hand = e.get("hand") or ("right" if midi >= 60 else "left")
        if hand not in ("left", "right"):
            hand = "right" if midi >= 60 else "left"
        notes_raw.append({
            "midi": midi,
            "spelledPitch": spelled if spelled and spelled[0].isalpha() else spelled_from_midi(midi, prefer_flats),
            "startTick": start,
            "durationTick": duration,
            "hand": hand,
            "staff": "bass" if hand == "left" else "treble",
            "velocity": int(e.get("velocity") or 84),
        })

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
    last_end = max(n["startTick"] + n["durationTick"] for n in cleaned)
    bar = int(round(PPQ * 4 * numerator / denominator))
    duration_tick = ((last_end + bar - 1) // bar) * bar
    measure_starts = list(range(0, duration_tick, bar))

    def emit_rests(hand: str, staff: str, voice: int, occupied: list[tuple[int, int]]) -> list[dict]:
        rests = []
        cursor = 0
        for start, end in sorted(occupied):
            if start > cursor:
                rest_cursor = cursor
                while rest_cursor < start:
                    next_bar = next((ms for ms in measure_starts if ms > rest_cursor), duration_tick)
                    chunk_end = min(start, next_bar)
                    if chunk_end > rest_cursor:
                        rests.append({"startTick": rest_cursor, "durationTick": chunk_end - rest_cursor, "hand": hand, "voice": voice, "staff": staff})
                    rest_cursor = chunk_end
            cursor = max(cursor, end)
        if cursor < duration_tick:
            rest_cursor = cursor
            while rest_cursor < duration_tick:
                next_bar = next((ms for ms in measure_starts if ms > rest_cursor), duration_tick)
                chunk_end = min(duration_tick, next_bar)
                if chunk_end > rest_cursor:
                    rests.append({"startTick": rest_cursor, "durationTick": chunk_end - rest_cursor, "hand": hand, "voice": voice, "staff": staff})
                rest_cursor = chunk_end
        return rests

    prefix = spec["id"].split("-")[1][:4]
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
                        "spelledPitch": item["spelledPitch"] if "#" in item["spelledPitch"] or "b" in item["spelledPitch"][1:2] or item["spelledPitch"][0].isalpha()
                            else spelled_from_midi(item["midi"], prefer_flats),
                        "startTick": group["startTick"],
                        "durationTick": group["durationTick"],
                        "hand": hand,
                        "voice": voice,
                        "staff": staff,
                        "velocity": min(127, max(1, item["velocity"])),
                    }
                    rec["spelledPitch"] = spelled_from_midi(item["midi"], prefer_flats)
                    if chord_id:
                        rec["chordId"] = chord_id
                    final_notes.append(rec)
                occupied.append((group["startTick"], group["startTick"] + group["durationTick"]))
            for rest in emit_rests(hand, staff, voice, occupied):
                rest_i += 1
                final_rests.append({"restId": f"{prefix}-r-{rest_i:04d}", **rest})

    final_notes.sort(key=lambda n: (n["startTick"], n["midi"], n["noteId"]))
    final_rests.sort(key=lambda r: (r["startTick"], r["restId"]))
    n_meas = len(measure_starts)
    opening_end = min(8, n_meas)
    highlight_start = min(max(1, n_meas // 3), n_meas)
    highlight_end = min(highlight_start + 15, n_meas)
    clips = [{
        "id": f"{spec['id']}-opening",
        "sourceScoreId": spec["id"],
        "title": f"开篇乐段（第 1–{opening_end} 小节）",
        "startTick": 0,
        "endTick": measure_starts[opening_end] if opening_end < n_meas else duration_tick,
        "startMeasure": 1,
        "endMeasure": opening_end,
    }]
    if highlight_end > highlight_start and highlight_start > 1:
        clips.append({
            "id": f"{spec['id']}-highlight",
            "sourceScoreId": spec["id"],
            "title": f"核心段落（第 {highlight_start}–{highlight_end} 小节）",
            "startTick": measure_starts[highlight_start - 1],
            "endTick": measure_starts[highlight_end] if highlight_end < n_meas else duration_tick,
            "startMeasure": highlight_start,
            "endMeasure": highlight_end,
        })

    score = {
        "schemaVersion": 1,
        "id": spec["id"],
        "title": spec["title"],
        "artist": spec["artist"],
        "contentStatus": "score_verified",
        "provenanceFile": f"songs/{spec['id']}.provenance.json",
        "ppq": PPQ,
        "durationTick": duration_tick,
        "measureStarts": measure_starts,
        "keySignatures": [{"tick": 0, "tonic": tonic, "mode": mode}],
        "timeSignatures": [{"tick": 0, "numerator": numerator, "denominator": denominator}],
        "tempoMap": [{"tick": 0, "bpm": round(bpm, 1) if not float(bpm).is_integer() else int(bpm)}],
        "style": {"mood": spec["mood"], "motif": spec["motif"]},
        "notes": final_notes,
        "rests": final_rests,
        "pedalEvents": [],
        "clips": clips,
    }
    return score


SONGS = [
    {
        "id": "follow-truth-that-you-leave",
        "title": "The Truth That You Leave",
        "artist": "Pianoboy高至豪",
        "category": "classical",
        "mood": "rain",
        "motif": "rain",
        "bpm": 130,
        "time_signature": "4/4",
        "key": "Bb",
        "events": "/Users/lukas/Documents/音乐/The Truth That You Leave 钢琴跟练/工程配置/events.json",
        "source": "The Truth That You Leave 钢琴跟练/工程配置/events.json",
        "heatTag": "跟练工程入库",
        "snapshotNote": "来自工作区钢琴跟练工程配置 events.json 的已核验逐音事件。",
        "scoreVersion": "跟练工程双手谱",
        "rank": 101,
    },
    {
        "id": "follow-jia-yi-bing-ding",
        "title": "甲乙丙丁",
        "artist": "张洪量 / 何洁",
        "category": "mandopop",
        "mood": "warm",
        "motif": "bokeh",
        "bpm": 65,
        "time_signature": "4/4",
        "key": "F",
        "events": "/Users/lukas/Documents/音乐/甲乙丙丁 钢琴跟练/完整副歌/events.json",
        "source": "甲乙丙丁 钢琴跟练/完整副歌/events.json",
        "heatTag": "跟练工程入库",
        "snapshotNote": "来自工作区钢琴跟练工程「完整副歌」已核验逐音事件。",
        "scoreVersion": "跟练工程完整副歌谱",
        "rank": 102,
    },
    {
        "id": "follow-never-see-me-again",
        "title": "Never See Me Again",
        "artist": "Kanye West",
        "category": "western_pop",
        "mood": "warm",
        "motif": "horizon",
        "bpm": 178,
        "time_signature": "4/4",
        "key": "F#",
        "events": "/Users/lukas/Documents/音乐/Never See Me Again 钢琴跟练/工程配置/events.json",
        "source": "Never See Me Again 钢琴跟练/工程配置/events.json",
        "heatTag": "跟练工程入库",
        "snapshotNote": "来自工作区钢琴跟练工程配置已核验逐音事件。",
        "scoreVersion": "跟练工程双手谱",
        "rank": 103,
    },
    {
        "id": "follow-jue-bie-shu",
        "title": "诀别书",
        "artist": "张敬轩",
        "category": "mandopop",
        "mood": "rain",
        "motif": "rain",
        "bpm": 78.9,
        "time_signature": "4/4",
        "key": "F",
        "events": "/Users/lukas/Documents/音乐/诀别书 钢琴跟练/工程配置/events-final-m8-c6-d6-a3-m4-split-score-20261201.json",
        "source": "诀别书 钢琴跟练/工程配置/events-final-m8-c6-d6-a3-m4-split-score-20261201.json",
        "heatTag": "跟练工程入库",
        "snapshotNote": "来自工作区钢琴跟练工程最终逐音事件。",
        "scoreVersion": "跟练工程双手谱",
        "rank": 104,
    },
    {
        "id": "follow-back-seat",
        "title": "BACK SEAT",
        "artist": "JYJ",
        "category": "jpop_acg",
        "mood": "night",
        "motif": "stars",
        "bpm": 72,
        "time_signature": "4/4",
        "key": "C",
        "events": "/Users/lukas/Documents/音乐/BACK SEAT 钢琴跟练/重制-20261201/events.json",
        "source": "BACK SEAT 钢琴跟练/重制-20261201/events.json",
        "heatTag": "跟练工程入库",
        "snapshotNote": "来自工作区钢琴跟练工程重制版已核验逐音事件。",
        "scoreVersion": "跟练工程双手谱",
        "rank": 105,
    },
    {
        "id": "follow-fuer-elise",
        "title": "致爱丽丝",
        "originalTitle": "Für Elise",
        "artist": "Ludwig van Beethoven（贝多芬）",
        "category": "classical",
        "mood": "minimal",
        "motif": "none",
        "bpm": 144,
        "time_signature": "3/8",
        "key": "Am",
        "events": "/Users/lukas/Documents/音乐/致爱丽丝 钢琴跟练/工程配置/events.json",
        "source": "致爱丽丝 钢琴跟练/工程配置/events.json",
        "heatTag": "跟练工程入库",
        "snapshotNote": "来自工作区钢琴跟练工程配置已核验逐音事件。",
        "scoreVersion": "跟练工程 3/8 双手谱",
        "rank": 106,
    },
    {
        "id": "follow-animals",
        "title": "Animals",
        "artist": "Maroon 5",
        "category": "western_pop",
        "mood": "night",
        "motif": "stars",
        "bpm": 95,
        "time_signature": "4/4",
        "key": "G",
        "events": "/Users/lukas/Documents/音乐/Animals 钢琴跟练/工程配置/events-midi-full.json",
        "source": "Animals 钢琴跟练/工程配置/events-midi-full.json",
        "heatTag": "跟练工程入库",
        "snapshotNote": "来自工作区钢琴跟练工程 MIDI 全曲逐音事件。",
        "scoreVersion": "跟练工程双手谱",
        "rank": 107,
    },
    {
        "id": "follow-normal-no-more",
        "title": "Normal No More",
        "artist": "TYSM",
        "category": "western_pop",
        "mood": "warm",
        "motif": "horizon",
        "bpm": 95,
        "time_signature": "4/4",
        "key": "G",
        "events": "/Users/lukas/Documents/音乐/Normal No More 钢琴跟练/工程配置/events.json",
        "source": "Normal No More 钢琴跟练/工程配置/events.json",
        "heatTag": "跟练工程入库",
        "snapshotNote": "来自工作区钢琴跟练工程配置已核验逐音事件。",
        "scoreVersion": "跟练工程双手谱",
        "rank": 108,
    },
    {
        "id": "follow-night-cruise-keys",
        "title": "夜间巡航",
        "artist": "原创跟练片段",
        "category": "original",
        "mood": "night",
        "motif": "stars",
        "bpm": 78,
        "time_signature": "4/4",
        "key": "C",
        "events": "/Users/lukas/Documents/音乐/夜间巡航/夜间巡航-按键时点.json",
        "source": "夜间巡航/夜间巡航-按键时点.json",
        "heatTag": "跟练工程入库",
        "snapshotNote": "来自工作区夜间巡航按键时点 JSON 的逐音事件（与内置小品「夜航微光」不是同一份谱）。",
        "scoreVersion": "跟练工程按键时点谱",
        "rank": 109,
    },
    {
        "id": "follow-someone-in-the-crowd",
        "title": "Someone in the Crowd",
        "artist": "La La Land Cast",
        "category": "western_pop",
        "mood": "warm",
        "motif": "bokeh",
        "bpm": 116.3,
        "time_signature": "4/4",
        "key": "Eb",
        "events": "/tmp/someone_events.json",
        "source": "Someone-in-the-Crowd-钢琴跟练/Someone-in-the-Crowd-新版钢琴跟练.mp4",
        "heatTag": "跟练成片入库",
        "snapshotNote": "工作区仅有跟练成片，按分体键盘可见下落音符命中线逐帧提取；画面标记 1=Eb、4/4、116.3 BPM。",
        "scoreVersion": "跟练成片下落音符转写",
        "rank": 110,
        "clean_neighbors": True,
    },
    {
        "id": "follow-always-with-me",
        "title": "Always with Me",
        "originalTitle": "いつも何度でも",
        "artist": "久石让",
        "category": "jpop_acg",
        "mood": "dawn",
        "motif": "horizon",
        "bpm": 64.5,
        "time_signature": "6/8",
        "key": "F",
        "events": "/Users/lukas/Documents/音乐/Always with Me 钢琴跟练/制作工具/构建输出-20261209-m22-m26-m28/ready/events.json",
        "source": "Always with Me 钢琴跟练/制作工具/构建输出-20261209-m22-m26-m28/ready/events.json",
        "heatTag": "跟练工程入库",
        "snapshotNote": "来自工作区 Always with Me 最新构建输出 ready/events.json 的逐音事件（6/8，28 小节）。",
        "scoreVersion": "跟练工程 6/8 双手谱",
        "rank": 111,
    },
    {
        "id": "follow-fuji-under-the-mountain",
        "title": "富士山下",
        "artist": "陈奕迅",
        "category": "mandopop",
        "mood": "rain",
        "motif": "rain",
        "bpm": 80,
        "time_signature": "4/4",
        "key": "F",
        "events": "/Users/lukas/Documents/音乐/钢琴模拟器/scores/follow-full/fuji_full_events.json",
        "source": "富士山下-素材探索/cmdragon-1171wprxf-page-1.svg",
        "heatTag": "跟练工程入库",
        "snapshotNote": "来自即琴公开 SVG（Thompralph 编曲，F 调，5 页）结构化音符提取的完整双手谱；第 3 小节与已核验前奏事件一致。",
        "scoreVersion": "即琴 SVG 完整双手谱",
        "rank": 112,
    },
    {
        "id": "follow-breathing-pain",
        "title": "会呼吸的痛",
        "artist": "梁静茹",
        "category": "mandopop",
        "mood": "rain",
        "motif": "rain",
        "bpm": 115,
        "time_signature": "4/4",
        "key": "G",
        "events": "/Users/lukas/Documents/音乐/钢琴模拟器/scores/follow-full/breathing_pain_full_events.json",
        "source": "会呼吸的痛 钢琴跟练/素材/w1.png",
        "heatTag": "跟练工程入库",
        "snapshotNote": "按人人钢琴四页双手五线谱（G 大调，第 1–79 小节，含反复 1./2. 结尾）转写完整谱；第 13–16 小节与已核验逐音对照一致。",
        "scoreVersion": "人人钢琴五线谱完整双手谱",
        "rank": 113,
    },
    {
        "id": "follow-yakimochi",
        "title": "ヤキモチ",
        "artist": "高橋優",
        "category": "jpop_acg",
        "mood": "warm",
        "motif": "bokeh",
        "bpm": 77,
        "time_signature": "4/4",
        "key": "B",
        "events": "/Users/lukas/Documents/音乐/钢琴模拟器/scores/follow-full/yakimochi_full_events.json",
        "source": "ヤキモチ 钢琴跟练/新谱库检索-20261207/B站-lemondemelan-公开谱图/谱图-1.jpg",
        "heatTag": "跟练工程入库",
        "snapshotNote": "第 1–8 小节沿用已核验 B 调移调事件；第 9–68 小节按 BiBiPiano 公开谱图 +5 半音转写完整双手谱。",
        "scoreVersion": "公开谱图移调完整双手谱",
        "rank": 114,
    },
    {
        "id": "follow-merry-christmas-mr-lawrence",
        "title": "圣诞快乐，劳伦斯先生",
        "originalTitle": "Merry Christmas Mr. Lawrence",
        "artist": "坂本龍一",
        "category": "classical",
        "mood": "minimal",
        "motif": "none",
        "bpm": 120,
        "time_signature": "4/4",
        "key": "Db",
        "events": "/Users/lukas/Documents/音乐/Merry Christmas Mr Lawrence 钢琴跟练/成片制作/ready-v2/events.json",
        "source": "Merry Christmas Mr Lawrence 钢琴跟练/成片制作/ready-v2/events.json",
        "heatTag": "跟练工程入库",
        "snapshotNote": "来自工作区钢琴跟练工程成片制作 ready-v2 已核验逐音事件。",
        "scoreVersion": "跟练工程双手谱",
        "rank": 115,
    },
    {
        "id": "follow-dandelion-promise",
        "title": "蒲公英的约定",
        "artist": "周杰伦",
        "category": "mandopop",
        "mood": "warm",
        "motif": "horizon",
        "bpm": 66,
        "time_signature": "4/4",
        "key": "C",
        "events": "/Users/lukas/Documents/音乐/钢琴模拟器/scores/follow-full/dandelion_full_events.json",
        "source": "蒲公英的约定 钢琴跟练/来源/公开MIDI/蒲公英的约定.mid",
        "heatTag": "跟练工程入库",
        "snapshotNote": "来自工作区已保存公开双手钢琴 MIDI（4/4、♩=66，约 69 小节），按左右手分轨导入完整谱。",
        "scoreVersion": "公开 MIDI 完整双手谱",
        "rank": 116,
    },
    {
        "id": "ref-23-slick",
        "title": "SLICK",
        "artist": "Victony",
        "category": "video_ref",
        "mood": "night",
        "motif": "stars",
        "bpm": 111,
        "time_signature": "4/4",
        "key": "Bm",
        "events": "/Users/lukas/Documents/音乐/钢琴模拟器/scores/follow-full/slick_full_events.json",
        "source": "SLICK — Victony 钢琴跟练/免费资源-20261203/作者公开谱面-4K.webm",
        "heatTag": "已有视频参考",
        "snapshotNote": "按 Rita B 公开谱视频可见钢琴织体转写 50 小节完整谱；第 21–28 小节与已核验读谱逐音一致。",
        "scoreVersion": "Rita B 公开谱完整双手谱（50 小节）",
        "rank": 23,
    },
]


def summarize(score: dict) -> dict:
    notes = score["notes"]
    left = {n["midi"] for n in notes if n["hand"] == "left"}
    right = {n["midi"] for n in notes if n["hand"] == "right"}
    low, high = min(n["midi"] for n in notes), max(n["midi"] for n in notes)
    bpm = score["tempoMap"][0]["bpm"]
    clips = []
    for clip in score["clips"]:
        n = sum(1 for x in notes if clip["startTick"] <= x["startTick"] < clip["endTick"])
        clips.append({**clip, "noteCount": n, "measureCount": clip["endMeasure"] - clip["startMeasure"] + 1, "shortLabel": f"第 {clip['startMeasure']}–{clip['endMeasure']} 小节", "startSeconds": round(clip["startTick"] / PPQ * 60 / bpm, 2), "endSeconds": round(clip["endTick"] / PPQ * 60 / bpm, 2)})
    return {
        "id": score["id"],
        "notes": len(notes),
        "rests": len(score["rests"]),
        "measures": len(score["measureStarts"]),
        "durationSeconds": round(score["durationTick"] / PPQ * 60 / bpm, 2),
        "range": f"{spelled_from_midi(low, True)}–{spelled_from_midi(high, True)}",
        "leftUnique": len(left),
        "rightUnique": len(right),
        "clips": clips,
        "key": score["keySignatures"][0],
        "time": score["timeSignatures"][0],
        "bpm": bpm,
    }


def main() -> None:
    out_dir = Path("/Users/lukas/Documents/音乐/钢琴模拟器/public/songs/scores")
    out_dir.mkdir(parents=True, exist_ok=True)
    summaries = []
    only = {s.strip() for s in __import__("os").environ.get("IMPORT_ONLY", "").split(",") if s.strip()}
    for spec in SONGS:
        if only and spec["id"] not in only:
            continue
        score = emit_score(spec)
        dest = out_dir / f"{spec['id']}.score.json"
        dest.write_text(json.dumps(score, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        info = summarize(score)
        info["spec"] = spec
        summaries.append(info)
        print(f"{spec['id']}: {info['measures']} bars, {info['notes']} notes, {info['durationSeconds']}s, {info['range']}")
    Path("/tmp/follow_import_summary.json").write_text(json.dumps(summaries, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
