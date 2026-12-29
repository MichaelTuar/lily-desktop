#!/usr/bin/env python3
"""Chatterbox Turbo / Nano driver for the Lily desktop app.

Speaks the same JSON-line protocol as tts_worker.py (one request per line on
stdin, one JSON response per line on stdout). Custom voices are audio clips in
the `voices/` folder; the clip is used as the voice-cloning reference audio
(``audio_prompt_path``).

Mode: LILY_CHATTERBOX_NANO=1 selects Chatterbox Nano (110M, same architecture,
smaller GPT2_small backbone + t3_nano_v1 weights); unset = Chatterbox Turbo
(350M). Each engine runs in its own worker process, so both can coexist.
"""

import base64
import io
import json
import os
import sys
import time
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VOICES_DIR = Path(os.environ.get("LILY_VOICES_DIR") or (ROOT / "voices"))

MAX_TEXT_CHARS = 1500

# Chatterbox Nano (110M) vs Turbo (350M): same class/architecture, nano=True
# loads the smaller GPT2_small backbone + t3_nano_v1 from ResembleAI/chatterbox-nano.
NANO = os.environ.get("LILY_CHATTERBOX_NANO", "").strip().lower() in ("1", "true", "yes", "nano")
MODE_LABEL = "Nano" if NANO else "Turbo"

_tts = None


def log(message):
    print(f"[tts_chatterbox] {message}", file=sys.stderr, flush=True)


def resolve_voice(voice_id):
    if not voice_id or not isinstance(voice_id, str):
        return None
    name = Path(voice_id).name
    path = VOICES_DIR / name
    if path.is_file():
        return path
    return None


def clean_text(text):
    t = str(text or "").strip()
    t = " ".join(t.split())
    if len(t) > MAX_TEXT_CHARS:
        t = t[:MAX_TEXT_CHARS]
    return t


def resolve_device():
    """Pick the synthesis device: LILY_TTS_DEVICE wins if set, otherwise use
    the GPU when CUDA is available and fall back to CPU. Chatterbox Turbo is
    several times faster on a CUDA GPU, which removes the mid-reply buffering
    (synthesis then outruns playback instead of trailing it)."""
    forced = os.environ.get("LILY_TTS_DEVICE")
    if forced:
        return forced
    try:
        import torch
        return "cuda" if torch.cuda.is_available() else "cpu"
    except Exception:
        return "cpu"


def ensure_model():
    global _tts
    if _tts is not None:
        return _tts
    import torch  # noqa: F401  (chatterbox imports it anyway)
    from chatterbox.tts_turbo import ChatterboxTurboTTS

    device = resolve_device()
    started = time.time()
    if NANO:
        # Nano only exists in upstream chatterbox with nano support (the
        # ResembleAI master copy / a package that exposes NANO_REPO_ID).
        _tts = ChatterboxTurboTTS.from_pretrained(device=device, nano=True)
    else:
        # Plain Turbo call: keeps Turbo working with stock PyPI chatterbox-tts
        # 0.1.7, whose from_pretrained(device) does NOT accept a `nano` kwarg.
        _tts = ChatterboxTurboTTS.from_pretrained(device=device)
    log(f"Chatterbox {MODE_LABEL} loaded in {time.time() - started:.2f}s on device={device} (sr={_tts.sr})")
    return _tts


def wav_bytes_from_audio(audio, sample_rate):
    """Convert a torch tensor (or array-like) into WAV bytes."""
    import numpy as np

    if hasattr(audio, "detach"):
        audio = audio.detach().cpu()
        if hasattr(audio, "numpy"):
            audio = audio.numpy()
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    if audio.size == 0:
        raise RuntimeError("The model produced no audio.")
    # Cloned-voice output comes out much quieter than PocketTTS (peak ~0.2-0.35
    # vs ~1.0), which made replies sound like "nothing happened". Normalize
    # loudness to match, with a peak cap to avoid clipping.
    rms = float(np.sqrt(np.mean(audio * audio)))
    if rms > 1e-6:
        audio = audio * (0.12 / rms)
        peak = float(np.abs(audio).max())
        if peak > 0.95:
            audio = audio * (0.95 / peak)
    pcm = np.clip(audio * 32767.0, -32768, 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(int(sample_rate))
        w.writeframes(pcm.tobytes())
    return buf.getvalue(), len(pcm) / float(sample_rate)


def synthesize(text, voice_id, exaggeration=0.0):
    path = resolve_voice(voice_id)
    if path is None:
        raise RuntimeError("That voice isn't in the voices folder anymore.")

    spoken = clean_text(text)
    if not spoken:
        raise RuntimeError("There is nothing to say.")

    # Mood->voice (#1): 0.0 = the tuned baseline; higher = more expressive
    # delivery (happy/surprised). Clamped to the param's valid range.
    try:
        ex = min(1.0, max(0.0, float(exaggeration)))
    except (TypeError, ValueError):
        ex = 0.0

    tts = ensure_model()
    wav = tts.generate(spoken, audio_prompt_path=str(path), exaggeration=ex)
    sample_rate = int(getattr(tts, "sr", 24000) or 24000)
    data, duration = wav_bytes_from_audio(wav, sample_rate)
    return data, sample_rate, duration


def handle(req):
    cmd = req.get("cmd")
    if cmd == "speak":
        rid = req.get("id")
        wav, rate, duration = synthesize(req.get("text"), req.get("voice"), req.get("exaggeration") or 0.0)
        log(f"voice={req.get('voice')} chars={len(str(req.get('text') or ''))} audio={duration:.2f}s")
        return {
            "id": rid,
            "ok": True,
            "audio": base64.b64encode(wav).decode("ascii"),
            "sampleRate": rate,
            "duration": round(duration, 3),
            "voice": req.get("voice"),
        }
    if cmd == "ping":
        try:
            ensure_model()
            return {"id": req.get("id"), "ok": True, "engine": "chatterbox", "variant": MODE_LABEL.lower(), "loaded": True}
        except Exception as exc:
            return {"id": req.get("id"), "ok": False, "error": f"Chatterbox {MODE_LABEL} not ready: {exc}"}
    raise RuntimeError("Unknown command: " + str(cmd))


def main():
    try:
        sys.stdin.reconfigure(encoding="utf-8")
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    out = sys.stdout
    sys.stdout = sys.stderr  # keep stray prints off the JSON protocol stream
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
