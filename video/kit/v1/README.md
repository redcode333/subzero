# SubZero demo kit

A 75-second maker's demo of SubZero, built from one real recording of the app. The cut is in `../subzero-demo.mp4` (no voice) and `../subzero-demo-voiced.mp4` (with narration).

## Model used for the recorded answers

The answers in `../responses/*.txt` are real model output from the app, captured once per question (overview, cut, remind, cancel) on this machine. The Gemini built-in (`gemini-3.5-flash`) was rate-limited (429) during the capture, so the app moved down its fallback chain. The server logs failures but not the model that answered a successful request, so the exact model for each answer is not recorded. The chain can only have answered with `gemini-3.5-flash-lite` or the Groq fallback `openai/gpt-oss-120b`.

The film replays these saved answers through `../replay-server.mjs`. The answers were not edited.

## Data

Sample data only. The film never touches real Gmail or bank data. The Netflix "already in your calendar" state is seeded in the browser's local storage for the take, so it does not call Google.

## Files

- `scenes.json`: the timeline. Cards, the take's captions and overlay (take time), and the voiceover cues (output time).
- `voiceover.txt`: the narration lines in cue order.
- `build.py`: draws the cards with ffmpeg `drawtext`, adds captions (black box, yellow shadow), fades every segment, adds an ambient pad, and writes `../subzero-demo.mp4`.
- `add_voice.py`: generates each narration line with edge-tts (`en-US-AvaNeural`), places it at its cue, ducks the pad under speech, and writes `../subzero-demo-voiced.mp4`.

## Rebuild

1. Start the replay server and the app pointed at it:
   - `node video/replay-server.mjs` (port 11600)
   - `LLM_BASE_URL=http://localhost:11600/v1 LLM_MODEL=replay`, then `npm run dev -- -p 3001`
2. Film: `node --experimental-strip-types video/film.mjs` (writes `../raw/*.webm`).
3. Build: `python video/kit/build.py`.
4. Narrate: `python video/kit/add_voice.py` (needs `pip install edge-tts`).
5. Stop the replay server, the dev server, and the browser after filming.

Fonts: the cards use Arial Bold, which `build.py` copies from `C:\Windows\Fonts`. The brand font is not used in the cards.
