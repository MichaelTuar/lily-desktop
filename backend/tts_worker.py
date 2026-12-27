#!/usr/bin/env python3
"""Local PocketTTS worker for the Lily desktop app.

Reads one JSON request per line on stdin and writes one JSON response per line
on stdout (responses carry base64 WAV audio). The model stays loaded between
requests so replies are quick after the first one.

Custom voices are audio clips in the `voices/` folder (5-15 s of one speaker).
PocketTTS clones the voice from the clip; the clip itself is never played back.
"""

import base64
import io
import json
import os
import re
import shutil
import subprocess
import sys
import time
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
ENGINE_DIR = Path(os.environ.get("LILY_TTS_DIR") or (ROOT / "assets" / "voice-engine"))
VOICES_DIR = Path(os.environ.get("LILY_VOICES_DIR") or (ROOT / "voices"))

TARGET_RATE = 24000
MAX_REFERENCE_SECONDS = 12
MAX_TEXT_CHARS = 1500
NUM_STEPS = 4
SILENCE_SCALE = 0.05
AUDIO_EXTS = {".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aac", ".mp4", ".webm", ".opus"}

try:
    import sherpa_onnx
    IMPORT_ERROR = None
except Exception as exc:  # pragma: no cover - shown to the user via the backend
    sherpa_onnx = None
    IMPORT_ERROR = str(exc)

_tts = None
_reference_cache = {}

# Cache of synthesized (voice, text) -> (wav, rate, duration) so that
# repeated identical speech produces identical audio (steady output).
_synth_cache = {}
_SYNTH_CACHE_MAX = 64


def log(message):
    print(f"[tts_worker] {message}", file=sys.stderr, flush=True)


def prettify_name(filename):
    base = Path(filename).stem.replace("_", " ")
    base = re.sub(r"\s+", " ", base).strip()
    return base or "My voice"


def list_voices():
    if not VOICES_DIR.is_dir():
        return []
    voices = []
    for entry in sorted(VOICES_DIR.iterdir(), key=lambda p: prettify_name(p.name).lower()):
        if not entry.is_file() or entry.name.startswith("."):
            continue
        if entry.suffix.lower() not in AUDIO_EXTS:
            continue
        voices.append({"id": entry.name, "name": prettify_name(entry.name)})
    return voices


def resolve_voice(voice_id):
    if not voice_id or not isinstance(voice_id, str):
        return None
    name = Path(voice_id).name
    if name != voice_id:
        return None
    for v in list_voices():
        if v["id"] == name:
            path = VOICES_DIR / name
            if path.is_file():
                return path
    return None


# ---------------------------------------------------------------------------
# Reference clip decoding / trimming
# ---------------------------------------------------------------------------
def decode_wav(path):
    with wave.open(str(path), "rb") as w:
        channels = w.getnchannels()
        width = w.getsampwidth()
        rate = w.getframerate()
        frames = w.getnframes()
        raw = w.readframes(frames)
    if width == 1:
        data = (np.frombuffer(raw, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    elif width == 2:
        data = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
    elif width == 3:
        b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3).astype(np.int32)
        v = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
        v = np.where(v >= 0x800000, v - 0x1000000, v)
        data = v.astype(np.float32) / 8388608.0
    elif width == 4:
        data = np.frombuffer(raw, dtype="<i4").astype(np.float32) / 2147483648.0
    else:
        raise ValueError(f"Unsupported WAV sample width: {width}")
    if channels > 1:
        data = data.reshape(-1, channels).mean(axis=1)
    return data.astype(np.float32), rate


def decode_with_ffmpeg(path):
    exe = shutil.which("ffmpeg")
    if not exe:
        raise RuntimeError(
            "That voice file format needs ffmpeg. Use a WAV file (or install ffmpeg)."
        )
    kwargs = {}
    if os.name == "nt":
        kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    proc = subprocess.run(
        [exe, "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(TARGET_RATE), "-f", "s16le", "-"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=60,
        **kwargs,
    )
    if proc.returncode != 0:
        msg = proc.stderr.decode("utf-8", errors="replace").strip().splitlines()
        detail = msg[-1] if msg else f"exit code {proc.returncode}"
        raise RuntimeError("Could not read that voice clip: " + detail)
    data = np.frombuffer(proc.stdout, dtype="<i2").astype(np.float32) / 32768.0
    return data, TARGET_RATE


def resample(samples, rate):
    if rate == TARGET_RATE or len(samples) == 0:
        return samples.astype(np.float32)
    n_out = max(1, int(round(len(samples) * TARGET_RATE / float(rate))))
    x_old = np.arange(len(samples), dtype=np.float64)
    x_new = np.arange(n_out, dtype=np.float64) * (len(samples) / float(n_out))
    return np.interp(x_new, x_old, samples).astype(np.float32)


def fit_reference(samples):
    if samples is None or len(samples) == 0:
        raise RuntimeError("That voice clip has no audio.")
    samples = np.asarray(samples, dtype=np.float32)
    peak = float(np.max(np.abs(samples)))
    if peak < 0.01:
        raise RuntimeError("That voice clip is silent.")

    gate = max(peak * 0.03, 0.006)
    loud = np.flatnonzero(np.abs(samples) >= gate)
    if len(loud) == 0:
        raise RuntimeError("That voice clip is silent.")

    pad = TARGET_RATE // 12  # ~80 ms of breathing room around the speech
    first = max(0, int(loud[0]) - pad)
    last = min(len(samples), int(loud[-1]) + 1 + pad)
    out = samples[first:last]

    max_len = TARGET_RATE * MAX_REFERENCE_SECONDS
    if len(out) > max_len:
        out = out[:max_len]
    if len(out) < TARGET_RATE * 0.5:
        raise RuntimeError("That voice clip is too short. Use 5 to 15 seconds of speech.")

    norm = float(np.max(np.abs(out)))
    if norm > 0:
        out = out * (0.92 / norm)
    return np.ascontiguousarray(np.clip(out, -1.0, 1.0), dtype=np.float32)


def get_reference(path):
    stat = path.stat()
    key = (str(path), stat.st_mtime_ns, stat.st_size)
    cached = _reference_cache.get(key)
    if cached is not None:
        return cached

    ext = path.suffix.lower()
    samples = None
    rate = TARGET_RATE
    if ext == ".wav":
        try:
            samples, rate = decode_wav(path)
        except Exception:
            samples, rate = decode_with_ffmpeg(path)
    else:
        samples, rate = decode_with_ffmpeg(path)

    samples = resample(samples, rate)
    fitted = fit_reference(samples)
    _reference_cache.clear()  # tiny cache; one reference per selected voice
    _reference_cache[key] = fitted
    return fitted


# ---------------------------------------------------------------------------
# PocketTTS engine
# ---------------------------------------------------------------------------
def ensure_engine():
    global _tts
    if _tts is not None:
        return _tts
    if sherpa_onnx is None:
        raise RuntimeError(
            "sherpa-onnx is not installed for Python. Run: python -m pip install sherpa-onnx"
            + (f" ({IMPORT_ERROR})" if IMPORT_ERROR else "")
        )

    files = {
        "lm_flow": "lm_flow.int8.onnx",
        "lm_main": "lm_main.int8.onnx",
        "encoder": "encoder.onnx",
        "decoder": "decoder.int8.onnx",
        "text_conditioner": "text_conditioner.onnx",
        "vocab_json": "vocab.json",
        "token_scores_json": "token_scores.json",
    }
    missing = [name for name in files.values() if not (ENGINE_DIR / name).is_file()]
    if missing:
        raise RuntimeError("Voice engine files are missing from assets/voice-engine: " + ", ".join(missing))

    started = time.time()
    config = sherpa_onnx.OfflineTtsConfig(
        model=sherpa_onnx.OfflineTtsModelConfig(
            pocket=sherpa_onnx.OfflineTtsPocketModelConfig(
                lm_flow=str(ENGINE_DIR / files["lm_flow"]),
                lm_main=str(ENGINE_DIR / files["lm_main"]),
                encoder=str(ENGINE_DIR / files["encoder"]),
                decoder=str(ENGINE_DIR / files["decoder"]),
                text_conditioner=str(ENGINE_DIR / files["text_conditioner"]),
                vocab_json=str(ENGINE_DIR / files["vocab_json"]),
                token_scores_json=str(ENGINE_DIR / files["token_scores_json"]),
            ),
            num_threads=max(2, min(4, os.cpu_count() or 2)),
            debug=False,
            provider="cpu",
        ),
        max_num_sentences=1,
        silence_scale=SILENCE_SCALE,
    )
    _tts = sherpa_onnx.OfflineTts(config)
    log(f"PocketTTS loaded in {time.time() - started:.2f}s ({_tts.sample_rate} Hz)")
    return _tts


def clean_text(text):
    t = str(text or "").strip()
    t = re.sub(r"```.*?```", " ", t, flags=re.S)
    t = re.sub(r"`([^`]*)`", r"\1", t)
    t = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"https?://\S+", "a link", t)
    t = re.sub(r"[*_#>`~]+", "", t)
    t = re.sub(r"\s+", " ", t).strip()
    if len(t) > MAX_TEXT_CHARS:
        cut = t[:MAX_TEXT_CHARS]
        stop = max(cut.rfind("."), cut.rfind("!"), cut.rfind("?"))
        t = cut[: stop + 1] if stop > MAX_TEXT_CHARS * 0.5 else cut.rstrip() + "."
    return t


def wav_bytes_from_samples(samples, rate):
    pcm = np.clip(samples * 32767.0, -32768, 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())
    return buf.getvalue(), len(pcm) / float(rate)


def synthesize(text, voice_id):
    path = resolve_voice(voice_id)
    if path is None:
        raise RuntimeError("That voice isn't in the voices folder anymore.")

    spoken = clean_text(text)
    if not spoken:
        raise RuntimeError("There is nothing to say.")

    cache_key = (voice_id, spoken)
    cached = _synth_cache.get(cache_key)
    if cached is not None:
        return cached

    tts = ensure_engine()
    reference = get_reference(path)

    gen = sherpa_onnx.GenerationConfig()
    gen.speed = 1.0
    gen.reference_audio = reference
    gen.reference_sample_rate = TARGET_RATE
    gen.num_steps = NUM_STEPS
    gen.silence_scale = SILENCE_SCALE

    # Leading ellipsis helps the model lock onto the reference voice before speech.
    audio = tts.generate("... " + spoken.lstrip(), gen)
    samples = np.asarray(audio.samples, dtype=np.float32).reshape(-1)
    rate = int(audio.sample_rate or TARGET_RATE)
    if samples.size == 0:
        raise RuntimeError("The voice produced no audio.")

    # Drop the priming silence at the start (up to 250 ms, stopping at first sound).
    max_trim = min(len(samples), int(rate * 0.25))
    if max_trim > 0:
        loud = np.flatnonzero(np.abs(samples[:max_trim]) > 0.02)
        if len(loud):
            skip = max(0, int(loud[0]) - int(rate * 0.01))
            samples = samples[skip:]

    # Trim trailing dead air (keep a short natural tail) so consecutive chunks
    # join seamlessly instead of leaving gaps between sentences.
    peak = float(np.max(np.abs(samples))) if samples.size else 0.0
    if peak > 0:
        gate = max(peak * 0.006, 0.001)
        loud = np.flatnonzero(np.abs(samples) > gate)
        if loud.size:
            end = min(len(samples), int(loud[-1]) + 1 + int(rate * 0.08))
            samples = samples[:end].copy()
        fade = min(len(samples), int(rate * 0.006))
        if fade > 1:
            samples[-fade:] *= np.linspace(1.0, 0.0, fade, dtype=np.float32)

    wav, duration = wav_bytes_from_samples(samples, rate)
    result = (wav, rate, duration)
    if len(_synth_cache) >= _SYNTH_CACHE_MAX:
        _synth_cache.clear()
    _synth_cache[cache_key] = result
    return result


def handle(req):
    cmd = req.get("cmd")
    if cmd == "speak":
        rid = req.get("id")
        started = time.time()
        wav, rate, duration = synthesize(req.get("text"), req.get("voice"))
        log(
            f"voice={req.get('voice')} chars={len(str(req.get('text') or ''))} "
            f"audio={duration:.2f}s synth={time.time() - started:.2f}s"
        )
        return {
            "id": rid,
            "ok": True,
            "audio": base64.b64encode(wav).decode("ascii"),
            "sampleRate": rate,
            "duration": round(duration, 3),
            "voice": req.get("voice"),
        }
    if cmd == "list_voices":
        return {"id": req.get("id"), "ok": True, "voices": list_voices()}
    if cmd == "ping":
        return {
            "id": req.get("id"),
            "ok": True,
            "engine": "pockettts",
            "loaded": _tts is not None,
            "sherpa": sherpa_onnx is not None,
        }
    raise RuntimeError("Unknown command: " + str(cmd))


def main():
    try:
        sys.stdin.reconfigure(encoding="utf-8")
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    out = sys.stdout
    sys.stdout = sys.stderr  # keep stray Python prints off the JSON protocol stream

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception:
            continue
        try:
            resp = handle(req)
        except Exception as exc:
            resp = {"id": req.get("id"), "ok": False, "error": str(exc)}
        try:
            out.write(json.dumps(resp, ensure_ascii=False) + "\n")
            out.flush()
        except Exception as exc:
            log(f"failed writing response: {exc}")
            break


if __name__ == "__main__":
    main()
