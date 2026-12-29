# Frozen Python environments (supply-chain hygiene, OWASP A03)

Lily's Node dependencies are already locked (`package-lock.json`) and audited
(`npm audit`). The Python voice and speech workers run from local virtual
environments that are **not** committed (they are gigabytes). To make them
reproducible — and to pin what was actually tested — each working environment
was captured with exact versions on 2026-12-25:

| File | Virtual env folder | Python | Packages | Used by |
|---|---|---|---|---|
| `tts-chatterbox.txt` | `tts-env-chatterbox\` | 3.11.9 | 114 | GPU voice worker (`backend/tts_chatterbox.py`) |
| `stt-whisper.txt` | `tts-env\` | 3.12.16 | 27 | Speech-to-text worker (`backend/stt_worker.py`, faster-whisper) |

> **2026-12-28 fresh-install fix:** `stt-whisper.txt` was re-frozen from a brand-new Python 3.12
> venv after testing `scripts\setup-stt.ps1` in an empty folder. The first capture (56 packages)
> carried experimental extras (`luxtts-onnx`, `piper_phonemize`, `librosa`, ...) that the
> speech-to-text worker never imports and that no longer install on Python 3.12. The same night
> `setup-stt.ps1` and `setup-chatterbox.ps1` were fixed so a fresh PC (no venv yet) no longer
> aborts on PowerShell's native-stderr handling.

The easiest way is `setup-lily.bat` (or the two helper scripts it calls):
`scripts\setup-stt.ps1` builds `tts-env` and downloads the Whisper `base.en`
model (~140 MB) into `assets\whisper\base.en`; `scripts\setup-chatterbox.ps1`
builds `tts-env-chatterbox`. Both scripts are safe to re-run and skip finished
steps.

Recreate an environment by hand from the Lily Desktop folder (adjust
`py -3.11` / `py -3.12` to the Python version you have installed):

```powershell
# GPU voice (Chatterbox Turbo). The +cu124 torch wheels live on the PyTorch index, not PyPI.
py -3.11 -m venv tts-env-chatterbox
.\tts-env-chatterbox\Scripts\python.exe -m pip install torch==2.6.0+cu124 torchaudio==2.6.0+cu124 --index-url https://download.pytorch.org/whl/cu124
.\tts-env-chatterbox\Scripts\python.exe -m pip install -r requirements\tts-chatterbox.txt --extra-index-url https://download.pytorch.org/whl/cu124

# Speech-to-text (faster-whisper). The model files are downloaded by scripts\setup-stt.ps1.
py -3.12 -m venv tts-env
.\tts-env\Scripts\python.exe -m pip install -r requirements\stt-whisper.txt
```

Optional CPU fallback voice (PocketTTS via `sherpa-onnx`) is installed in your
normal Python, not a repo venv:

```powershell
python -m pip install sherpa-onnx numpy
```

## Official sources (use these, not mirrors)

- **Chatterbox Turbo** — Resemble AI: <https://github.com/resemble-ai/chatterbox>
  (model weights via Resemble AI's official Hugging Face organization).
- **faster-whisper** — SYSTRAN: <https://github.com/SYSTRAN/faster-whisper>
  (model: `Systran/faster-whisper-base.en`, downloaded by `scripts\setup-stt.ps1`
  into `assets\whisper\base.en`; gitignored because `model.bin` is ~138 MB).
- **PocketTTS / sherpa-onnx** — <https://github.com/k2-fsa/sherpa-onnx> (PyPI).
- **Ollama** — <https://ollama.com> (LLM runtime).
  - Base model used by `Modelfile.lily-g4b` (the default persona):
    `hf.co/mradermacher/Huihui-gemma-4-E2B-it-abliterated-i1-GGUF:IQ4_XS`
    (Ollama pulls it when you run `ollama create lily-g4b -f Modelfile.lily-g4b`).
  - Base model used by `Modelfile.partner-qwen4` (optional alternate persona):
    `hf.co/mradermacher/gemma-3-4b-it-roleplay-tuned-v2-i1-GGUF:Q4_K_M`
    (`ollama create partner-qwen4 -f Modelfile.partner-qwen4`).
- **ffmpeg** (optional, for MP3/M4A/OGG voice clips) — official builds from
  <https://ffmpeg.org/download.html> (Windows builds: gyan.dev or BtbN).

## Honest limits (still open, tracked in `SECURITY-REVIEW.md`)

- These are **version pins captured from a working machine**, not hash-locked
  reproducible builds (`pip freeze` gives names + versions, not SHA-256 hashes).
- Model weights (Ollama GGUF, Whisper, Chatterbox voice models) are trusted
  by **provenance** (official sources), not verified by a checksum in code.
- No automated CVE scanner watches the Python packages the way `npm audit` watches
  the Node packages. Update deliberately and re-capture these files when you do.
- Re-capturing after an upgrade:
  `tts-env-chatterbox\Scripts\python.exe -m pip freeze > requirements\tts-chatterbox.txt`
  (then re-add the header comment lines).
