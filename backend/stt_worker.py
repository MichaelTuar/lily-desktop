#!/usr/bin/env python3
"""Local speech-to-text worker for the Lily desktop app (offline).

Reads one JSON request per line on stdin and writes one JSON response per line
on stdout. Audio arrives as base64 WAV (what the chat window records from the
microphone). The Whisper model stays loaded between requests so short
utterances transcribe quickly.

Model: faster-whisper base.en, already downloaded under assets/whisper/.
"""

import base64
import io
import json
import os
import re
import sys
import tempfile
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
WHISPER_ROOT = ROOT / "assets" / "whisper"
TARGET_RATE = 16000
DEVICE = os.environ.get("LILY_WHISPER_DEVICE") or "cpu"
COMPUTE_TYPE = os.environ.get("LILY_WHISPER_COMPUTE") or "int8"

_model = None
_model_dir = None


def log(message):
    print(f"[stt_worker] {message}", file=sys.stderr, flush=True)


def find_model_dir():
    global _model_dir
    if _model_dir:
        return _model_dir
    env_dir = os.environ.get("LILY_WHISPER_DIR")
    if env_dir:
        p = Path(env_dir)
        if (p / "model.bin").is_file():
            _model_dir = str(p)
            return _model_dir
    preferred = WHISPER_ROOT / "models--Systran--faster-whisper-base.en" / "snapshots"
    if preferred.is_dir():
        for snap in sorted(preferred.iterdir()):
            if (snap / "model.bin").is_file():
                _model_dir = str(snap)
                return _model_dir
    # Last resort: any local Whisper model folder checked into assets/whisper.
    if WHISPER_ROOT.is_dir():
        for hit in sorted(WHISPER_ROOT.glob("**/model.bin")):
            _model_dir = str(hit.parent)
            return _model_dir
    raise RuntimeError(
        "Speech model not found in assets/whisper. Expected "
        "assets/whisper/models--Systran--faster-whisper-base.en/snapshots/*/model.bin."
    )


def get_model():
    global _model
    if _model is None:
        from faster_whisper import WhisperModel

        model_dir = find_model_dir()
        started = time.time()
        _model = WhisperModel(
            model_dir,
            device=DEVICE,
            compute_type=COMPUTE_TYPE,
            local_files_only=True,
        )
        log(f"loaded faster-whisper ({DEVICE}/{COMPUTE_TYPE}) from {model_dir} in {time.time() - started:.2f}s")
    return _model


# ---------------------------------------------------------------------------
# Audio decoding -> mono float32 at 16 kHz
# ---------------------------------------------------------------------------
def _to_16k_mono(samples, rate):
    data = np.asarray(samples, dtype=np.float32).reshape(-1)
    if data.size == 0:
        return data
    if rate != TARGET_RATE and rate > 0:
        n_out = max(1, int(round(len(data) * TARGET_RATE / float(rate))))
        x_old = np.arange(len(data), dtype=np.float64)
        x_new = np.linspace(0.0, len(data) - 1.0, n_out)
        data = np.interp(x_new, x_old, data).astype(np.float32)
    data = np.nan_to_num(data, nan=0.0, posinf=1.0, neginf=-1.0)
    return np.ascontiguousarray(data, dtype=np.float32)


def _decode_with_soundfile(raw):
    import soundfile as sf

    with sf.SoundFile(io.BytesIO(raw)) as handle:
        rate = int(handle.samplerate)
        frames = handle.read(dtype="float32", always_2d=True)
    if frames.size == 0:
        return np.zeros(0, dtype=np.float32)
    mono = frames.mean(axis=1) if frames.shape[1] > 1 else frames[:, 0]
    return _to_16k_mono(mono, rate)


def _decode_with_pyav(raw, suffix):
    import av

    fd, tmp_path = tempfile.mkstemp(prefix="lily_stt_", suffix=suffix or ".bin")
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(raw)
        chunks = []
        with av.open(tmp_path) as container:
            if not container.streams.audio:
                raise RuntimeError("The recording has no audio stream.")
            stream = container.streams.audio[0]
            try:
                resampler = av.audio.resampler.AudioResampler(format="flt", layout="mono", rate=TARGET_RATE)
            except Exception:
                resampler = av.AudioResampler(format="flt", layout="mono", rate=TARGET_RATE)

            def drain(outs):
                if outs is None:
                    return
                if not isinstance(outs, (list, tuple)):
                    outs = [outs]
                for out in outs:
                    if out is not None:
                        chunks.append(np.asarray(out.to_ndarray(), dtype=np.float32).reshape(-1))

            for frame in container.decode(stream):
                drain(resampler.resample(frame))
            drain(resampler.resample(None))
        if not chunks:
            return np.zeros(0, dtype=np.float32)
        return np.ascontiguousarray(np.concatenate(chunks), dtype=np.float32)
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass


def decode_audio(raw, mime):
    if not raw or len(raw) < 44:
        raise RuntimeError("No audio received.")
    suffix = ".bin"
    m = (mime or "").split(";")[0].strip().lower()
    suffix = {
        "audio/wav": ".wav",
        "audio/x-wav": ".wav",
        "audio/wave": ".wav",
        "audio/webm": ".webm",
        "audio/ogg": ".ogg",
        "audio/mp4": ".m4a",
        "audio/mpeg": ".mp3",
        "audio/flac": ".flac",
    }.get(m, ".bin")

    # WAV is by far the common case (the chat window sends 16-bit PCM WAV).
    if raw[:4] == b"RIFF" and raw[8:12] == b"WAVE":
        try:
            import wave

            with wave.open(io.BytesIO(raw), "rb") as handle:
                channels = handle.getnchannels()
                width = handle.getsampwidth()
                rate = handle.getframerate()
                frames = handle.readframes(handle.getnframes())
            if width == 2:
                data = np.frombuffer(frames, dtype="<i2").astype(np.float32) / 32768.0
            elif width == 1:
                data = (np.frombuffer(frames, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
            elif width == 4:
                data = np.frombuffer(frames, dtype="<i4").astype(np.float32) / 2147483648.0
            else:
                data = None
            if data is not None:
                if channels > 1:
                    data = data.reshape(-1, channels).mean(axis=1)
                return _to_16k_mono(data, rate)
        except Exception:
            pass  # fall through to soundfile / PyAV

    try:
        return _decode_with_soundfile(raw)
    except Exception:
        pass
    return _decode_with_pyav(raw, suffix)


def transcribe(raw, mime):
    samples = decode_audio(raw, mime)
    duration = len(samples) / float(TARGET_RATE)
    if duration < 0.15:
        return "", duration
    # Skip near-silent clips: Whisper likes to invent words for pure noise.
    rms = float(np.sqrt(np.mean(np.square(samples)))) if samples.size else 0.0
    if rms < 0.0012:
        return "", duration
    model = get_model()
    segments, _info = model.transcribe(
        samples,
        beam_size=1,
        best_of=1,
        temperature=0.0,
        condition_on_previous_text=False,
        without_timestamps=True,
        vad_filter=False,
    )
    parts = [seg.text.strip() for seg in segments if seg.text and seg.text.strip()]
    text = re.sub(r"\s+", " ", " ".join(parts)).strip()
    return text, duration


def handle(req):
    cmd = req.get("cmd")
    if cmd == "transcribe":
        started = time.time()
        b64 = req.get("audio")
        if not isinstance(b64, str) or not b64:
            raise RuntimeError("No audio received.")
        try:
            raw = base64.b64decode(b64)
        except Exception as exc:
            raise RuntimeError(f"Could not read the audio: {exc}")
        text, duration = transcribe(raw, req.get("mime") or "")
        log(
            f"transcribed {duration:.2f}s audio ({len(raw)} bytes) in "
            f"{time.time() - started:.2f}s: {text[:120]}"
        )
        return {
            "id": req.get("id"),
            "ok": True,
            "text": text,
            "duration": round(duration, 3),
        }
    if cmd == "ping":
        return {
            "id": req.get("id"),
            "ok": True,
            "engine": "faster-whisper-base.en",
            "loaded": _model is not None,
            "modelDir": _model_dir or "",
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
