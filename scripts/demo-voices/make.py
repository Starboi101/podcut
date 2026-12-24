"""Makes the demo's audio: a synthetic reading of every line in src/lib/demoScript.json.

Writes public/demo/<name>.mp3 and src/lib/demoTakes.json (length, waveform, word times).
The voice model is Kokoro-82M (Apache 2.0), the export that also reports timings:
https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped

    pip install kokoro-onnx numpy       # and ffmpeg on the PATH
    python scripts/demo-voices/make.py <folder with onnx/model.onnx, tokenizer.json and voices/*.bin>
"""

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from kokoro_onnx.tokenizer import Tokenizer

ROOT = Path(__file__).resolve().parents[2]
MODEL = Path(sys.argv[1])
RATE = 24000
FRAME = 600  # samples per unit of the model's timings
GAP = 0.85  # silence between lines; the edit room splits on 0.7 s or more
EDGE = 0.35  # silence before the first line and after the last

script = json.loads((ROOT / "src/lib/demoScript.json").read_text())
vocab = json.loads((MODEL / "tokenizer.json").read_text())["model"]["vocab"]
model = ort.InferenceSession(str(MODEL / "onnx/model.onnx"))
g2p = Tokenizer()
rng = np.random.default_rng(7)


def phonemes(text, voice):
    p = g2p.phonemize(text.replace("’", "'"), "en-gb" if voice[0] == "b" else "en-us")
    return "".join(c for c in p if c in vocab)


def read(text, voice, speed=1.0, cache={}):
    """The line as audio, and each written word's (start, end) in seconds."""
    if (text, voice, speed) in cache:
        return cache[text, voice, speed]
    ph = phonemes(text, voice)
    style = np.fromfile(MODEL / f"voices/{voice}.bin", np.float32).reshape(-1, 1, 256)[len(ph)]
    ids = np.array([[0, *(vocab[c] for c in ph), 0]], np.int64)
    out = model.run(None, {"input_ids": ids, "style": style, "speed": np.array([speed], np.float32)})
    wave, durs = out[0].flatten(), out[1].flatten()
    edges = np.concatenate([[0], np.cumsum(durs)]) * FRAME / RATE  # token i sounds from edges[i] to edges[i + 1]

    # Where each spoken word sits among the phonemes.
    spans, at = [], 0
    for w in ph.split(" "):
        if any(c.isalpha() for c in w):
            spans.append((at, at + len(w)))
        at += len(w) + 1
    words = text.split(" ")
    if len(spans) != len(words):
        # Some words are said as one ("of the"): share the line out by how long each is on its own.
        size = np.cumsum([0] + [len(phonemes(w, voice).strip()) + 1 for w in words])
        cut = np.round(size / size[-1] * len(ph)).astype(int)
        spans = list(zip(cut[:-1], cut[1:]))
    times = [(edges[a + 1], edges[min(b, len(ph)) + 1]) for a, b in spans]

    # Trim the model's own silence so the pauses are ours, with soft edges.
    loud = np.flatnonzero(np.abs(wave) > 0.01)
    a, b = max(0, loud[0] - 480), min(len(wave), loud[-1] + 1440)
    wave = wave[a:b].copy()
    wave[:240] *= np.linspace(0, 1, 240)
    wave[-960:] *= np.linspace(1, 0, 960)
    off, end = a / RATE, len(wave) / RATE
    times = [(min(max(s - off, 0), end), min(max(e - off, 0), end)) for s, e in times]
    cache[text, voice, speed] = wave, times
    return wave, times


def phone(wave):
    """As heard through a phone's memo app: no lows, no highs."""
    f = np.fft.rfft(wave)
    hz = np.fft.rfftfreq(len(wave), 1 / RATE)
    f *= 1 / (1 + (180 / np.maximum(hz, 1)) ** 4) / (1 + (hz / 3800) ** 6)
    return np.fft.irfft(f, len(wave))


def noise(n, shape):
    """Noise whose loudness at each pitch follows shape(hz)."""
    hz = np.fft.rfftfreq(n, 1 / RATE)
    x = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * shape(hz), n)
    return x / np.abs(x).max()


def rain(secs):
    n = int(secs * RATE)
    bed = noise(n, lambda hz: np.exp(-(((np.log2(np.maximum(hz, 1)) - 11.3) / 1.5) ** 2)))
    swell = 0.75 + 0.25 * np.sin(np.arange(n) / RATE * 0.7)
    out = bed * swell * 0.35
    for at in rng.integers(0, n - 2400, int(secs * 45)):  # drops on a tin roof
        t = np.arange(1200) / RATE
        out[at : at + 1200] += np.sin(2 * np.pi * rng.uniform(900, 2600) * t) * np.exp(-t * rng.uniform(120, 260)) * rng.uniform(0.03, 0.22)
    return out


def fans(secs):
    n = int(secs * RATE)
    t = np.arange(n) / RATE
    air = noise(n, lambda hz: 1 / (1 + (hz / 420) ** 2) * (hz > 40))
    hum = sum(np.sin(2 * np.pi * f * t + i) * g for i, (f, g) in enumerate([(98, 0.10), (147, 0.05), (196, 0.03)]))
    return air * (0.4 + 0.04 * np.sin(t * 2 * np.pi * 1.3)) + hum


def save(name, wave, bars, words=None, peak=0.84):
    fade = int(0.02 * RATE)
    wave = np.asarray(wave, np.float32)
    wave[:fade] *= np.linspace(0, 1, fade)
    wave[-fade:] *= np.linspace(1, 0, fade)
    wave = wave / np.abs(wave).max() * peak
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-"]
    cmd += ["-map_metadata", "-1", "-c:a", "libmp3lame", "-b:a", "56k", str(ROOT / f"public/demo/{name}.mp3")]
    subprocess.run(cmd, input=wave.tobytes(), check=True)
    peaks = np.array([np.abs(p).max() for p in np.array_split(wave, bars)])
    take = {"duration": round(len(wave) / RATE, 2), "peaks": [round(float(p), 3) for p in peaks / peaks.max()]}
    if words:
        take["words"] = [[[round(float(s), 2), round(float(e), 2)] for s, e in line] for line in words]
    return take


takes = {}
silence = lambda secs: np.zeros(int(secs * RATE), np.float32)
(ROOT / "public/demo").mkdir(parents=True, exist_ok=True)
for name, cut in script["cuts"].items():
    parts, words, at = [silence(EDGE)], [], EDGE
    for i, (speaker, text) in enumerate(cut["rows"]):
        wave, times = read(text, cut["cast"][speaker])
        if speaker == "TEMP PICKUP":
            wave = phone(wave)
        gap = silence(GAP if i < len(cut["rows"]) - 1 else EDGE)
        parts += [wave, gap]
        words.append([(at + s, at + e) for s, e in times])
        at += (len(wave) + len(gap)) / RATE
    takes[name] = save(name, np.concatenate(parts), 120, words)
for name, memo in script["memos"].items():
    if "sound" in memo:
        wave = {"rain": rain, "fans": fans}[memo["sound"]](memo["secs"])
    else:
        said, _ = read(memo["text"], memo["voice"], memo.get("speed", 1.0))
        wave = np.concatenate([silence(EDGE), phone(said), silence(EDGE)])
        wave = wave + noise(len(wave), lambda hz: 1 / (1 + (hz / 900) ** 2)) * 0.004  # a room, not a vacuum
    takes[name] = save(name, wave, 60, peak=0.35 if "sound" in memo else 0.84)
lines = [f"  {json.dumps(k)}: {json.dumps(v, separators=(',', ':'))}" for k, v in takes.items()]
(ROOT / "src/lib/demoTakes.json").write_text("{\n" + ",\n".join(lines) + "\n}\n")
for k, v in takes.items():
    print(f"{k:20} {v['duration']:6.1f} s")
