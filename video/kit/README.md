# SubZero storyboard demo kit

A 71.6-second demo drawn as a pencil storyboard. Four story panels are sketched by hand, six shots play the real app inside hand-drawn browser outlines, and two panels close the story. Outputs:

- `../subzero-storyboard.mp4`: with narration, SFX and pad.
- `../subzero-storyboard-novoice.mp4`: the same cut without narration (SFX and pad only).

The earlier cuts (`../subzero-demo.mp4`, `../subzero-demo-voiced.mp4`) are kept, and their kit is in `v1/`.

## Files

- `scenes.json`: the timeline. Panel and shot durations, one narration line per panel, SFX cues, which slice of the recorded take each shot plays, and the screen positions the pencil marks point at (recorded by `video/film.mjs`).
- `sketch/index.html`, `sketch/sketch.js`: the storyboard panels, drawn with rough.js. Strokes draw on with `stroke-dashoffset`, highlights and text wipe on with a clip rect, and every shape is re-seeded 8 times a second so the lines boil.
- `sketch/vendor/`: `rough.js` (rough.js 4, bundled) and `caveat.woff2` (Caveat 400, from `@fontsource/caveat`, SIL Open Font License). Both are local, so rendering needs no network.
- `render.mjs`: Playwright renders every segment frame by frame at 15 fps, 1920x1080. Shots pick their frames from the take.
- `assemble.py`: makes the 30 fps clips, joins them with a wipe, generates the SFX and pad with ffmpeg, generates narration with edge-tts, ducks the pad under the voice, and writes both MP4s and `voiceover.txt`.
- `voiceover.txt`: written by `assemble.py` from `scenes.json`.
- `v1/`: the earlier kit (drawn-out app demo with captions), unchanged apart from its paths.

## Sources

- **Narration:** edge-tts, voice `en-US-AvaNeural`, generated at build time.
- **Real app footage:** `video/raw/*.webm`, recorded by `video/film.mjs` against the saved responses in `video/responses/`. No new model calls were made for this cut.
- **SFX (pencil scratch, page flip, phone buzz):** generated here with ffmpeg `anoisesrc` and `sine` sources plus filters. No third-party sound files are used, so no licence applies.
- **Pad:** a generated soft chord (ffmpeg `aevalsrc`), low-passed with a slow tremolo.
- **Fonts:** Caveat (OFL) for the handwriting. Shot text is the real app, which uses its own fonts.
- **Drawing library:** rough.js (MIT).

## Model used for the recorded answers

The answers in `../responses/*.txt` are real model output, captured once per question on this machine. Gemini `gemini-3.5-flash` returned 429 during the capture, so the app used its fallback chain. The server logs failures but not the model that answered a success, so the exact model per answer is not recorded. It was `gemini-3.5-flash-lite` or Groq `openai/gpt-oss-120b`.

## Rebuild

1. Extract the take at 30 fps (once per recording):
   `ffmpeg -i video/raw/<take>.webm -vf "fps=30,scale=1360:765" -q:v 4 video/raw/frames/f%05d.jpg`
2. Render the panels: `node video/kit/render.mjs` (all segments, or pass ids such as `01 07`).
3. Assemble: `python video/kit/assemble.py` (needs `pip install edge-tts`).

Film first if you need a new take: `node --experimental-strip-types video/film.mjs`, with the replay server (`node video/replay-server.mjs`) and the dev server pointed at it (`LLM_BASE_URL=http://localhost:11600/v1 LLM_MODEL=replay`).

## Known limits

- Transitions are wipes (ffmpeg `xfade wipeleft`), not a drawn page flip.
- The logo uses Caveat, not the product's own type. The black box with yellow "Zero" matches the app's logo.
- Shot 07's circle and shot 09's circle were placed from positions recorded in the take, so they match that take only. Re-filming needs `scenes.json` `boxes` updated.
