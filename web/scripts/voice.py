# /// script
# requires-python = ">=3.12"
# dependencies = ["kokoro-onnx", "soundfile"]
# ///
"""Speaks lines of text with Kokoro, a free voice model (Apache 2.0) that runs on this computer.

uv run voice.py MODELS OUT < lines.json    writes OUT/0.wav, OUT/1.wav ... and prints their lengths in seconds

MODELS holds kokoro-v1.0.onnx and voices-v1.0.bin from github.com/thewh1teagle/kokoro-onnx/releases
"""

import json
import sys
from pathlib import Path

import soundfile
from kokoro_onnx import Kokoro

models, out = map(Path, sys.argv[1:3])
out.mkdir(parents=True, exist_ok=True)
voice = Kokoro(str(models / "kokoro-v1.0.onnx"), str(models / "voices-v1.0.bin"))
lengths = []
for n, line in enumerate(json.load(sys.stdin)):
    sound, rate = voice.create(line, voice="am_fenrir", speed=1.2, lang="en-us")
    soundfile.write(out / f"{n}.wav", sound, rate)
    lengths.append(len(sound) / rate)
print(json.dumps(lengths))
