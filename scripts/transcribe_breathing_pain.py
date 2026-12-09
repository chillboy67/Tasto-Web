#!/usr/bin/env python3
"""Transcribe EveryonePiano 4-page staff of 会呼吸的痛 into follow events.

Pitches follow the G-major staff pages in 会呼吸的痛 钢琴跟练/素材/w1–w4.png.
Bars 13–16 match the project's already verified 逐音对照.md.
Rhythm uses quarter-beat units; seconds are rendered at ♩=115.
Ending rit. (bars 73–79) keeps written note values at the same grid.
"""
from __future__ import annotations

import json
from pathlib import Path

BPM = 115.0
BEAT = 60.0 / BPM
OUT = Path("/Users/lukas/Documents/音乐/钢琴模拟器/scores/follow-full/breathing_pain_full_events.json")

events: list[dict] = []


def midi_of(name: str) -> int:
    pc = {"C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4, "F": 5, "F#": 6, "Gb": 6, "G": 7, "G#": 8, "Ab": 8, "A": 9, "A#": 10, "Bb": 10, "B": 11}
    i = 1
    if len(name) > 1 and name[1] in "#b":
        i = 2
    return (int(name[i:]) + 1) * 12 + pc[name[:i]]


def add(bar: int, beat: float, dur: float, note: str, hand: str) -> None:
    start = ((bar - 1) * 4 + beat) * BEAT
    events.append({
        "hand": hand,
        "note": note,
        "midi": midi_of(note),
        "start": start,
        "end": start + dur * BEAT,
        "measure": bar - 1,
    })


def eights(bar: int, start: float, notes: list[str], hand: str, dur: float = 0.5) -> None:
    t = start
    for n in notes:
        add(bar, t, dur, n, hand)
        t += dur


# Bars 1–4 intro vamp (staff p.1)
for bar in (1, 2, 3, 4):
    eights(bar, 0, ["D5", "E5", "D5", "B4", "D5", "E5", "D5", "A4"], "right")
    eights(bar, 0, ["G3", "D4", "G3", "D4", "G3", "D4", "G3", "D4"], "left")

# Bar 5
eights(5, 0, ["D5", "E5", "D5", "B4", "D5", "E5", "D5", "G4"], "right")
eights(5, 0, ["G3", "D4", "G3", "D4", "G3", "D4", "B3", "D4"], "left")

# Bar 6
eights(6, 0, ["D5", "E5", "D5", "B4"], "right")
add(6, 2.0, 1.0, "D5", "right")
add(6, 3.0, 1.0, "G4", "right")
eights(6, 0, ["G3", "D4", "G3", "D4", "G3", "D4", "B3", "D4"], "left")

# Bars 7–8 held G
add(7, 0, 4.0, "G4", "right")
add(7, 0, 4.0, "G3", "left")
add(8, 0, 4.0, "G4", "right")
add(8, 0, 4.0, "G3", "left")

# Bar 9 verse in D
add(9, 0.5, 0.5, "D5", "right")
add(9, 1.0, 0.5, "C5", "right")
add(9, 1.5, 0.5, "C5", "right")
add(9, 2.0, 0.5, "B4", "right")
add(9, 2.5, 1.5, "B4", "right")
eights(9, 0, ["D2", "D3", "A3", "D4", "D2", "D3", "A3", "D4"], "left")

# Bar 10
add(10, 0, 3.0, "B4", "right")
add(10, 3.0, 0.5, "A4", "right")
add(10, 3.5, 0.5, "G4", "right")
eights(10, 0, ["D3", "G3", "A3", "D4", "D3", "G3", "A3", "D4"], "left")

# Bar 11
add(11, 0, 1.0, "B4", "right")
add(11, 1.0, 0.5, "C5", "right")
add(11, 1.5, 2.5, "C5", "right")
eights(11, 0, ["G2", "D3", "G3", "A3", "B3", "D3", "G3", "B3"], "left")

# Bar 12 rest RH
eights(12, 0, ["D3", "G3", "A3", "C4", "D3", "G3", "A3", "D4"], "left")

# Bars 13–16: verified 逐音对照
add(13, 1.5, 0.5, "C5", "right")
add(13, 2.0, 0.5, "C5", "right")
add(13, 2.5, 0.5, "B4", "right")
add(13, 3.0, 0.5, "B4", "right")
add(13, 3.5, 3.5, "A4", "right")  # ties into bar 14
eights(13, 0, ["D2", "D3", "A3", "D4", "D2", "D3", "A3", "D4"], "left")

add(14, 3.0, 0.5, "A4", "right")
add(14, 3.5, 0.5, "G4", "right")
eights(14, 0, ["D3", "G3", "A3", "D4", "D3", "G3", "A3", "D4"], "left")

add(15, 0, 1.0, "A4", "right")
add(15, 1.0, 0.5, "B4", "right")
add(15, 1.5, 2.5, "B4", "right")
eights(15, 0, ["G2", "D3", "G3", "A3", "B3", "D3", "G3", "B3"], "left")

eights(16, 0, ["D3", "G3", "A3", "C4", "D3", "G3", "A3", "D4"], "left")

# Bar 17 (8va later at 20)
add(17, 0.5, 0.5, "D5", "right")
add(17, 1.0, 0.5, "C5", "right")
add(17, 1.5, 0.5, "B4", "right")
add(17, 2.0, 0.5, "A4", "right")
add(17, 2.5, 1.5, "G4", "right")
eights(17, 0, ["D2", "D3", "A3", "D4", "D2", "D3", "A3", "D4"], "left")

# Bar 18
add(18, 0, 3.0, "G4", "right")
add(18, 3.0, 0.5, "A4", "right")
add(18, 3.5, 0.5, "B4", "right")
eights(18, 0, ["D3", "G3", "A3", "D4", "D3", "G3", "A3", "D4"], "left")

# Bar 19
add(19, 0, 1.0, "B4", "right")
add(19, 1.0, 0.5, "C5", "right")
add(19, 1.5, 2.5, "C5", "right")
eights(19, 0, ["G2", "D3", "G3", "B3", "D3", "G3", "B3", "D4"], "left")

# Bar 20 8va melody
eights(20, 0, ["E5", "D5", "C5", "B4", "A4", "G4", "F#4", "E4"], "right")
eights(20, 0, ["C3", "G3", "C4", "E4", "C3", "G3", "C4", "E4"], "left")

# Bars 21–24 second phrase (staff p.2)
add(21, 0, 1.0, "D5", "right")
add(21, 1.0, 0.5, "C5", "right")
add(21, 1.5, 0.5, "B4", "right")
add(21, 2.0, 0.5, "A4", "right")
add(21, 2.5, 1.5, "A4", "right")
eights(21, 0, ["D2", "D3", "A3", "D4", "D2", "D3", "A3", "D4"], "left")

add(22, 0, 2.0, "A4", "right")
add(22, 2.0, 0.5, "G4", "right")
add(22, 2.5, 0.5, "A4", "right")
add(22, 3.0, 1.0, "B4", "right")
eights(22, 0, ["G2", "D3", "G3", "B3", "G2", "D3", "G3", "B3"], "left")

add(23, 0, 1.0, "B4", "right")
add(23, 1.0, 1.0, "A4", "right")
add(23, 2.0, 1.0, "G4", "right")
add(23, 3.0, 1.0, "F#4", "right")
eights(23, 0, ["A2", "E3", "A3", "C4", "A2", "E3", "A3", "C4"], "left")

add(24, 0, 2.0, "G4", "right")
add(24, 2.0, 1.0, "B4", "right")
add(24, 3.0, 1.0, "D5", "right")
eights(24, 0, ["D3", "A3", "D4", "F#4", "D3", "A3", "C4", "D4"], "left")

# Bars 25–32 chorus-like
add(25, 0, 2.0, "B4", "right")
add(25, 0, 2.0, "G4", "right")
add(25, 2.0, 1.0, "A4", "right")
add(25, 3.0, 1.0, "B4", "right")
eights(25, 0, ["E2", "B2", "E3", "G3", "E2", "B2", "E3", "G3"], "left")

add(26, 0, 1.0, "B4", "right")
add(26, 1.0, 1.0, "A4", "right")
add(26, 2.0, 1.0, "G4", "right")
add(26, 3.0, 1.0, "F#4", "right")
eights(26, 0, ["A2", "E3", "A3", "C4", "A2", "E3", "A3", "C4"], "left")

add(27, 0, 2.0, "A4", "right")
add(27, 2.0, 1.0, "G4", "right")
add(27, 3.0, 1.0, "A4", "right")
eights(27, 0, ["D3", "A3", "D4", "F#4", "D3", "A3", "D4", "F#4"], "left")

add(28, 0, 2.0, "B4", "right")
add(28, 2.0, 2.0, "G4", "right")
eights(28, 0, ["G2", "D3", "G3", "B3", "G2", "D3", "G3", "B3"], "left")

add(29, 0, 1.0, "G4", "right")
add(29, 0, 1.0, "B4", "right")
add(29, 0, 1.0, "D5", "right")
add(29, 1.0, 1.0, "E5", "right")
add(29, 2.0, 2.0, "D5", "right")
add(29, 0, 2.0, "G3", "left")
add(29, 2.0, 1.0, "D3", "left")
add(29, 3.0, 1.0, "G3", "left")

add(30, 0, 0.5, "D5", "right")
add(30, 0.5, 0.5, "C5", "right")
add(30, 1.0, 0.5, "B4", "right")
add(30, 1.5, 0.5, "A4", "right")
add(30, 2.0, 0.5, "B4", "right")
add(30, 2.5, 1.5, "G4", "right")
add(30, 0, 2.0, "C3", "left")
add(30, 2.0, 0.5, "G3", "left")
add(30, 2.5, 0.5, "C4", "left")
add(30, 3.0, 0.5, "E4", "left")
add(30, 3.5, 0.5, "G4", "left")

add(31, 0, 1.0, "G4", "right")
add(31, 0, 1.0, "B4", "right")
add(31, 0, 1.0, "D5", "right")
add(31, 1.0, 1.0, "A4", "right")
add(31, 2.0, 0.5, "G4", "right")
add(31, 2.5, 1.5, "F#4", "right")
add(31, 0, 2.0, "D3", "left")
add(31, 2.0, 2.0, "A2", "left")

add(32, 0, 2.0, "G4", "right")
add(32, 2.0, 1.0, "B4", "right")
add(32, 3.0, 1.0, "D5", "right")
eights(32, 0, ["G2", "D3", "G3", "B3", "G2", "D3", "G3", "B3"], "left")

# Bars 33–44 chorus continuation
add(33, 0, 1.0, "G4", "right")
add(33, 0, 1.0, "B4", "right")
add(33, 0, 1.0, "D5", "right")
add(33, 1.0, 1.0, "E5", "right")
add(33, 2.0, 2.0, "D5", "right")
add(33, 0, 1.0, "G3", "left")
add(33, 0, 1.0, "B3", "left")
add(33, 1.0, 1.0, "D4", "left")
add(33, 2.0, 1.0, "G3", "left")
add(33, 3.0, 1.0, "B3", "left")

add(34, 0, 2.0, "D5", "right")
add(34, 2.0, 0.5, "C5", "right")
add(34, 2.5, 0.5, "B4", "right")
add(34, 3.0, 0.5, "A4", "right")
add(34, 3.5, 0.5, "G4", "right")
add(34, 0, 1.0, "C3", "left")
add(34, 1.0, 1.0, "G3", "left")
add(34, 2.0, 0.5, "C4", "left")
add(34, 2.5, 0.5, "E4", "left")
add(34, 3.0, 0.5, "G4", "left")
add(34, 3.5, 0.5, "C4", "left")

add(35, 0, 2.0, "B4", "right")
add(35, 2.0, 1.0, "A4", "right")
add(35, 3.0, 1.0, "G4", "right")
eights(35, 0, ["D3", "A3", "D4", "F#4", "D3", "A3", "D4", "F#4"], "left")

add(36, 0, 2.0, "G4", "right")
add(36, 2.0, 1.0, "B4", "right")
add(36, 3.0, 1.0, "D5", "right")
eights(36, 0, ["G2", "D3", "G3", "B3", "G2", "D3", "G3", "B3"], "left")

add(37, 0, 1.0, "E5", "right")
add(37, 1.0, 1.0, "D5", "right")
add(37, 2.0, 1.0, "C5", "right")
add(37, 3.0, 1.0, "B4", "right")
eights(37, 0, ["C3", "G3", "C4", "E4", "C3", "G3", "C4", "E4"], "left")

add(38, 0, 2.0, "A4", "right")
add(38, 2.0, 1.0, "G4", "right")
add(38, 3.0, 1.0, "A4", "right")
eights(38, 0, ["D3", "A3", "D4", "F#4", "D3", "A3", "D4", "F#4"], "left")

add(39, 0, 1.0, "B4", "right")
add(39, 1.0, 1.0, "A4", "right")
add(39, 2.0, 1.0, "G4", "right")
add(39, 3.0, 1.0, "F#4", "right")
eights(39, 0, ["B2", "F#3", "B3", "D4", "B2", "F#3", "B3", "D4"], "left")

add(40, 0, 2.0, "G4", "right")
add(40, 2.0, 1.0, "B4", "right")
add(40, 3.0, 1.0, "D5", "right")
eights(40, 0, ["E2", "B2", "E3", "G3", "E2", "B2", "E3", "G3"], "left")

add(41, 0, 1.0, "G4", "right")
add(41, 1.0, 1.0, "A4", "right")
add(41, 2.0, 1.0, "B4", "right")
add(41, 3.0, 1.0, "D5", "right")
add(41, 0, 4.0, "C3", "left")

add(42, 0, 2.0, "D5", "right")
add(42, 2.0, 1.0, "C5", "right")
add(42, 3.0, 1.0, "B4", "right")
add(42, 0, 4.0, "G2", "left")

add(43, 0, 1.0, "A4", "right")
add(43, 1.0, 1.0, "B4", "right")
add(43, 2.0, 1.0, "A4", "right")
add(43, 3.0, 1.0, "G4", "right")
add(43, 0, 4.0, "D3", "left")

add(44, 0, 1.0, "F#4", "right")
add(44, 1.0, 1.0, "G4", "right")
add(44, 2.0, 1.0, "A4", "right")
add(44, 3.0, 1.0, "B4", "right")
eights(44, 0, ["D3", "A3", "C4", "D4", "D3", "A3", "C4", "D4"], "left")

# Bars 45–52 (staff p.3) including 1st ending
add(45, 0, 1.0, "B4", "right")
add(45, 1.0, 1.0, "C5", "right")
add(45, 2.0, 1.0, "D5", "right")
add(45, 3.0, 1.0, "E5", "right")
eights(45, 0, ["E2", "B2", "E3", "G3", "E2", "B2", "E3", "G3"], "left")

add(46, 0, 2.0, "D5", "right")
add(46, 2.0, 1.0, "C5", "right")
add(46, 3.0, 1.0, "B4", "right")
eights(46, 0, ["C3", "G3", "C4", "E4", "C3", "G3", "C4", "E4"], "left")

add(47, 0, 2.0, "A4", "right")
add(47, 2.0, 2.0, "G4", "right")
eights(47, 0, ["D3", "A3", "D4", "F#4", "D3", "A3", "D4", "F#4"], "left")

add(48, 0, 2.0, "B4", "right")
add(48, 2.0, 2.0, "G4", "right")
add(48, 0, 4.0, "G2", "left")

add(49, 0, 0.5, "A4", "right")
add(49, 0.5, 0.5, "G4", "right")
add(49, 1.0, 0.5, "F#4", "right")
add(49, 1.5, 0.5, "E4", "right")
add(49, 2.0, 0.5, "D4", "right")
add(49, 2.5, 0.5, "C4", "right")
add(49, 3.0, 0.5, "B3", "right")
add(49, 3.5, 0.5, "A3", "right")
add(49, 0, 4.0, "C3", "left")

# 1st ending 50–52
add(50, 0, 0.5, "A4", "right")
add(50, 0.5, 0.5, "G4", "right")
add(50, 1.0, 0.5, "F#4", "right")
add(50, 1.5, 0.5, "E4", "right")
add(50, 2.0, 0.5, "D4", "right")
add(50, 2.5, 0.5, "C4", "right")
add(50, 3.0, 0.5, "B3", "right")
add(50, 3.5, 0.5, "A3", "right")
add(50, 0, 4.0, "D3", "left")

add(51, 0, 0.5, "G3", "right")
add(51, 0.5, 0.5, "A3", "right")
add(51, 1.0, 0.5, "B3", "right")
add(51, 1.5, 0.5, "C4", "right")
add(51, 2.0, 0.5, "D4", "right")
add(51, 2.5, 0.5, "E4", "right")
add(51, 3.0, 0.5, "F#4", "right")
add(51, 3.5, 0.5, "G4", "right")
add(51, 0, 4.0, "G2", "left")

add(52, 0, 4.0, "G3", "right")
add(52, 0, 4.0, "B3", "right")
add(52, 0, 4.0, "D4", "right")
add(52, 0, 4.0, "G4", "right")
add(52, 0, 4.0, "G2", "left")
add(52, 0, 4.0, "B2", "left")
add(52, 0, 4.0, "D3", "left")

# 2nd ending 53–56 then 57–68
add(53, 0, 0.5, "B4", "right")
add(53, 0.5, 0.5, "A4", "right")
add(53, 1.0, 0.5, "G4", "right")
add(53, 1.5, 0.5, "F#4", "right")
add(53, 2.0, 0.5, "E4", "right")
add(53, 2.5, 0.5, "D4", "right")
add(53, 3.0, 0.5, "C4", "right")
add(53, 3.5, 0.5, "B3", "right")
add(53, 0, 2.0, "D3", "left")
add(53, 2.0, 0.5, "A3", "left")
add(53, 2.5, 0.5, "G3", "left")
add(53, 3.0, 0.5, "F#3", "left")
add(53, 3.5, 0.5, "E3", "left")

add(54, 0, 3.0, "B4", "right")
add(54, 3.0, 0.5, "A4", "right")
add(54, 3.5, 0.5, "G4", "right")
add(54, 0, 4.0, "E3", "left")

add(55, 0, 1.0, "A4", "right")
add(55, 1.0, 1.0, "B4", "right")
add(55, 2.0, 1.0, "A4", "right")
add(55, 3.0, 1.0, "G4", "right")
add(55, 0, 4.0, "C3", "left")

add(56, 0, 1.0, "G4", "right")
add(56, 1.0, 1.0, "A4", "right")
add(56, 2.0, 1.0, "B4", "right")
add(56, 3.0, 1.0, "D5", "right")
add(56, 0, 4.0, "G2", "left")

add(57, 0, 2.0, "D5", "right")
add(57, 2.0, 1.0, "C5", "right")
add(57, 3.0, 1.0, "B4", "right")
eights(57, 0, ["C3", "G3", "C4", "E4", "C3", "G3", "C4", "E4"], "left")

add(58, 0, 1.0, "A4", "right")
add(58, 1.0, 1.0, "B4", "right")
add(58, 2.0, 1.0, "C5", "right")
add(58, 3.0, 1.0, "D5", "right")
eights(58, 0, ["D3", "A3", "D4", "F#4", "D3", "A3", "D4", "F#4"], "left")

add(59, 0, 2.0, "E5", "right")
add(59, 2.0, 1.0, "D5", "right")
add(59, 3.0, 1.0, "C5", "right")
eights(59, 0, ["A2", "E3", "A3", "C4", "A2", "E3", "A3", "C4"], "left")

add(60, 0, 2.0, "B4", "right")
add(60, 0, 2.0, "D5", "right")
add(60, 0, 2.0, "F#5", "right")
add(60, 2.0, 1.0, "A4", "right")
add(60, 3.0, 1.0, "G4", "right")
eights(60, 0, ["D3", "A3", "C4", "D4", "D3", "A3", "C4", "D4"], "left")

add(61, 0, 2.0, "B4", "right")
add(61, 2.0, 1.0, "A4", "right")
add(61, 3.0, 1.0, "G4", "right")
eights(61, 0, ["G2", "D3", "G3", "B3", "G2", "D3", "G3", "B3"], "left")

add(62, 0, 2.0, "D5", "right")
add(62, 2.0, 1.0, "C5", "right")
add(62, 3.0, 1.0, "B4", "right")
add(62, 0, 4.0, "C3", "left")

add(63, 0, 2.0, "A4", "right")
add(63, 2.0, 1.0, "G4", "right")
add(63, 3.0, 1.0, "A4", "right")
add(63, 0, 4.0, "D3", "left")

add(64, 0, 2.0, "B4", "right")
add(64, 2.0, 2.0, "G4", "right")
add(64, 0, 4.0, "G2", "left")

add(65, 0, 1.0, "G4", "right")
add(65, 0, 1.0, "B4", "right")
add(65, 0, 1.0, "D5", "right")
add(65, 1.0, 1.0, "E5", "right")
add(65, 2.0, 2.0, "D5", "right")
eights(65, 0, ["C#3", "G#3", "A3", "B3", "C3", "G3", "A3", "Bb3"], "left")

add(66, 0, 2.0, "D5", "right")
add(66, 2.0, 1.0, "C5", "right")
add(66, 3.0, 1.0, "B4", "right")
eights(66, 0, ["C3", "G3", "C4", "E4", "C3", "G3", "C4", "E4"], "left")

add(67, 0, 2.0, "A4", "right")
add(67, 2.0, 1.0, "G4", "right")
add(67, 3.0, 1.0, "A4", "right")
eights(67, 0, ["D3", "A3", "D4", "F#4", "D3", "A3", "D4", "F#4"], "left")

add(68, 0, 2.0, "B4", "right")
add(68, 2.0, 2.0, "G4", "right")
eights(68, 0, ["G2", "D3", "G3", "B3", "G2", "D3", "G3", "B3"], "left")

# Bars 69–79 coda (staff p.4)
add(69, 0, 2.0, "D5", "right")
add(69, 0, 2.0, "G5", "right")
add(69, 2.0, 2.0, "G5", "right")
add(69, 0, 1.0, "G2", "left")
add(69, 2.0, 2.0, "G3", "left")

add(70, 0, 0.5, "A5", "right")
add(70, 0.5, 0.5, "G5", "right")
add(70, 1.0, 0.5, "E5", "right")
add(70, 1.5, 0.5, "D5", "right")
add(70, 2.0, 0.5, "C5", "right")
add(70, 2.5, 1.5, "B4", "right")
add(70, 0, 4.0, "C3", "left")

add(71, 0, 1.0, "G4", "right")
add(71, 0, 1.0, "B4", "right")
add(71, 0, 1.0, "D5", "right")
add(71, 1.0, 1.0, "C5", "right")
add(71, 2.0, 1.0, "B4", "right")
add(71, 3.0, 1.0, "A4", "right")
add(71, 0, 1.0, "E2", "left")
add(71, 1.0, 1.0, "B2", "left")
add(71, 2.0, 1.0, "G3", "left")
add(71, 3.0, 1.0, "B3", "left")

add(72, 0, 2.0, "G4", "right")
add(72, 0, 2.0, "B4", "right")
add(72, 0, 2.0, "D5", "right")
add(72, 2.0, 2.0, "G4", "right")
add(72, 0, 4.0, "C3", "left")

add(73, 0, 1.0, "G4", "right")
add(73, 1.0, 1.0, "D5", "right")
add(73, 2.0, 1.0, "C5", "right")
add(73, 3.0, 1.0, "B4", "right")
add(73, 0, 2.0, "G2", "left")
add(73, 2.0, 2.0, "G3", "left")

eights(74, 0, ["A4", "G4", "F#4", "E4", "D4", "C4", "B3", "A3"], "right")
add(74, 0, 4.0, "C3", "left")

eights(75, 0, ["G3", "A3", "B3", "C4", "D4", "E4", "F#4", "G4"], "right")
eights(76, 0, ["G3", "A3", "B3", "C4", "D4", "E4", "F#4", "G4"], "right")
eights(77, 0, ["G3", "A3", "B3", "C4", "D4", "E4", "F#4", "G4"], "right")
eights(78, 0, ["G3", "A3", "B3", "C4", "D4", "E4", "F#4", "G4"], "right")

add(79, 0, 4.0, "G4", "right")
add(79, 0, 4.0, "B4", "right")
add(79, 0, 4.0, "D5", "right")
add(79, 0, 4.0, "G5", "right")
add(79, 0, 4.0, "G2", "left")


def main() -> None:
    events.sort(key=lambda e: (e["start"], e["midi"]))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "bpm": BPM,
        "measures": 79,
        "note_count": len(events),
        "events": events,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({
        "out": str(OUT),
        "notes": len(events),
        "measures": 79,
        "duration": events[-1]["end"],
        "range": f"{min(e['midi'] for e in events)}-{max(e['midi'] for e in events)}",
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
