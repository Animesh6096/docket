# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["mlx-audio", "soundfile"]
# ///
"""Speaks lines of text with Qwen3-TTS, a free voice model (Apache 2.0) that runs on an Apple Silicon Mac.

uv run voice.py MODEL OUT < lines.json    writes OUT/0.wav, OUT/1.wav ... and prints their lengths in seconds

MODEL is mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit or a folder that holds its files
"""

import json
import sys
from contextlib import redirect_stdout
from pathlib import Path

import mlx.core as mx
import numpy as np
import soundfile
from mlx_audio.tts.utils import load_model

TONE = (
    "Relaxed, warm and confident, like showing a colleague something you are proud of. "
    "Conversational, with lively intonation, a fairly quick pace and a short natural pause between sentences."
)

out = Path(sys.argv[2])
with redirect_stdout(sys.stderr):  # it reports its progress, and only the lengths belong in the output
    model = load_model(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
lengths = []
for n, line in enumerate(json.load(sys.stdin)):
    mx.random.seed(7)
    parts = model.generate(text=line, voice="aiden", instruct=TONE, lang_code="english")
    sound = np.concatenate([np.array(part.audio) for part in parts])
    heard = np.flatnonzero(np.abs(sound) > 0.01)
    sound = sound[max(0, heard[0] - 1200) : heard[-1] + 2400]  # no silence at either end
    soundfile.write(out / f"{n}.wav", sound, model.sample_rate)
    lengths.append(len(sound) / model.sample_rate)
print(json.dumps(lengths))
