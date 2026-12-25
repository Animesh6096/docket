# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "soundfile"]
# ///
"""Mixes the walkthrough's sound: the voice, and music, clicks and keys made here, so nothing needs a licence.

uv run sound.py OUT.wav < {"length": 90, "lines": [["0.wav", 3.1]], "clicks": [5], "keys": [6], "logos": [0]}
"""

import json
import sys

import numpy as np
import soundfile
from scipy.signal import butter, fftconvolve, resample_poly, sosfilt

RATE = 48000
noise = np.random.default_rng(3).standard_normal


def hertz(note):
    return 440 * 2 ** ((note - 69) / 12)


def level(decibels):
    return 10 ** (decibels / 20)


def seconds(length):
    return np.arange(int(length * RATE)) / RATE


def band(sound, low, high):
    return sosfilt(butter(2, [low, high], "band", fs=RATE, output="sos"), sound)


def add(track, sound, at, gain=1.0):
    start = int(at * RATE)
    part = sound[: max(0, len(track) - start)]
    track[start : start + len(part)] += part * gain


def bell(note, length=2.5):
    """A soft electric piano note."""
    t = seconds(length)
    wave = np.sin(2 * np.pi * hertz(note) * t + 0.9 * np.exp(-6 * t) * np.sin(4 * np.pi * hertz(note) * t))
    return wave * np.exp(-2.2 * t) * np.minimum(1, t / 0.006) * np.minimum(1, (length - t) / 0.1)


def pad(note, length):
    """A slow, warm chord note that overlaps the next chord."""
    t = seconds(length)
    wave = sum(np.sin(2 * np.pi * hertz(note) * k * d * t) / k**2.2 for k in (1, 2, 3, 4) for d in (0.9985, 1.0015))
    return wave * np.sin(np.pi * t / length) ** 0.8


def tap(length, low, high, decay):
    t = seconds(length)
    return band(noise(len(t)), low, high) * np.exp(-t * decay)


def click():
    """A mouse button: down, and up 70 ms later."""
    sound = np.zeros(int(0.16 * RATE))
    t = seconds(0.03)
    for at, gain, pitch in ((0, 1, 1900), (0.07, 0.55, 2500)):
        add(sound, tap(0.03, 1200, 7000, 260) + 0.5 * np.sin(2 * np.pi * pitch * t) * np.exp(-t * 220), at, gain)
    return sound / np.abs(sound).max()


def logo():
    """Three sheets landing, then a rising chord."""
    sound = np.zeros(int(4 * RATE))
    for n in range(3):
        t = seconds(0.32)
        add(sound, band(noise(len(t)), 400, 2500) * np.sin(np.pi * t / 0.32) ** 3, 0.02 + n * 0.16, 0.05)
        add(sound, tap(0.12, 90, 900, 45), 0.26 + n * 0.16, 0.5)
    for n, note in enumerate((62, 69, 74, 78, 81)):
        add(sound, bell(note, 3), 0.78 + n * 0.07, 0.24)
    return sound


def music(length):
    """D, B minor, G, A at an easy pace: a pad, a low note and a few plucked ones."""
    beat, track = 0.68, np.zeros(int(length * RATE))
    chords = ((38, 57, 62, 66, 69, 76), (35, 57, 62, 66, 69, 73), (31, 59, 62, 66, 69, 74), (33, 57, 62, 64, 69, 71))
    for bar in range(int(length / (4 * beat)) + 1):
        root, *notes = chords[bar % 4]
        start = bar * 4 * beat
        for note in notes[:4]:
            add(track, pad(note, 6 * beat), max(0, start - beat), 0.05)
        add(track, pad(root + 12, 5 * beat), start, 0.09)
        for step, pick in enumerate((0, 2, 4, 3, 1, 4, 2, 3) if bar % 2 else (4, 2, 3, 1, 4, 3, 2, 0)):
            add(track, bell(notes[pick] + 12), start + step * beat / 2, 0.055 if step % 4 else 0.085)
    t = seconds(1.8)
    room = np.stack([band(noise(len(t)), 200, 5000) * np.exp(-3.2 * t) for _ in "lr"], 1)
    wet = np.stack([fftconvolve(track, side / np.sqrt((side**2).sum()))[: len(track)] for side in room.T], 1)
    sound = track[:, None] * 0.7 + wet * 0.6
    t = seconds(length)[: len(track)]
    edge = np.clip(np.minimum(t / 1.5, (length - t) / 3), 0, 1)  # fades in and out
    return sound / np.sqrt((sound**2).mean()) * edge[:, None]


plan = json.load(sys.stdin)
voice, effects = (np.zeros(int(plan["length"] * RATE)) for _ in "ve")
for file, at in plan["lines"]:
    sound, rate = soundfile.read(file)
    sound = resample_poly(sound, RATE, rate)
    loud = np.abs(sound) > 0.02 * np.abs(sound).max()
    add(voice, sound, at, level(-19) / np.sqrt((sound[loud] ** 2).mean()))  # every line equally loud
for at in plan["clicks"]:
    add(effects, click(), at, level(-15))
for at in plan["keys"]:
    add(effects, tap(0.05, 900, 4500, 130 + 30 * noise()), at, level(-20 + noise()))
for at in plan["logos"]:
    add(effects, logo(), at, level(-10))
smooth = np.ones(int(0.35 * RATE)) / int(0.35 * RATE)
talking = np.minimum(1, fftconvolve(np.abs(voice) > level(-45), smooth, "same") * 2)
quieter = level(-33 - 5 * talking)[:, None]  # the music makes way for the voice
mix = (voice + effects)[:, None] + music(plan["length"]) * quieter
soundfile.write(sys.argv[1], np.tanh(mix / 0.9) * 0.9, RATE)
