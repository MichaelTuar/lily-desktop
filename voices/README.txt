CUSTOM VOICES
=============

Put your custom voice clips in this folder. Each audio clip becomes one voice
in Lily's voice dropdown

How to add a voice:
- Easiest: click the "+" button next to the voice dropdown in Lily's chat
  window and pick an audio file (it gets copied here).
- Or just copy an audio file into this folder yourself. New files show up in the
  voice dropdown automatically within a few seconds (also in "Open Voices Folder"
  in Lily's right-click / tray menu).

What makes a good voice clip:
- 5 to 15 seconds of ONE person talking clearly (a clean 8-12 s clip works well).
- No music, no other voices, no background noise.
- WAV is best (24 kHz mono 16-bit). MP3, M4A, FLAC, OGG, MP4 etc. also work if
  ffmpeg is installed on the PC.
- The first 12 seconds after trimming silence are used.

How it works:
- Lily uses PocketTTS (Kyutai, CC-BY-4.0) through sherpa-onnx, fully offline.
- The model learns the timbre from your clip and speaks new sentences in that
  voice. Your recording itself is never played back as a reply.
- The engine model files live in assets\voice-engine (see LICENSE there).
- Requires Python with sherpa-onnx and numpy installed
  (python -m pip install sherpa-onnx numpy).

