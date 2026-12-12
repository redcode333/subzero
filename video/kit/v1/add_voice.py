"""Adds a narration track to video/subzero-demo.mp4 and writes video/subzero-demo-voiced.mp4.

Lines come from scenes.json ("voiceover", output time). Speech is generated with edge-tts
(en-US-AvaNeural), each line is placed at its cue, and the ambient pad is ducked while speaking.
Run after build.py: python video/kit/add_voice.py
"""
import asyncio
import json
import pathlib
import subprocess
import sys

import edge_tts

HERE = pathlib.Path(__file__).resolve().parent
VIDEO = HERE.parent.parent
FFMPEG = r"C:\Users\abhinav\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.1-full_build\bin\ffmpeg.exe"
FFPROBE = FFMPEG.replace("ffmpeg.exe", "ffprobe.exe")
VOICE = "en-US-AvaNeural"
VO_DIR = HERE / "voice"
SRC = VIDEO / "subzero-demo.mp4"
OUT = VIDEO / "subzero-demo-voiced.mp4"

scenes = json.loads((HERE / "scenes.json").read_text(encoding="utf-8"))
lines = scenes["voiceover"]


async def speak(text, path):
    await edge_tts.Communicate(text, VOICE).save(str(path))


def duration(path):
    out = subprocess.run(
        [FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True,
    ).stdout
    return float(out.strip())


def main():
    VO_DIR.mkdir(exist_ok=True)
    clips = []
    for i, line in enumerate(lines):
        path = VO_DIR / f"line-{i:02d}.mp3"
        asyncio.run(speak(line["text"], path))
        clips.append((line["at"], path, duration(path)))

    # A line that runs into the next cue would talk over it; report it rather than hide it.
    for i, (at, _, length) in enumerate(clips[:-1]):
        nxt = clips[i + 1][0]
        if at + length > nxt:
            print(f"warning: line {i} ({length:.1f}s) runs past the next cue at {nxt}s")

    inputs = ["-i", str(SRC)]
    filters = []
    for i, (at, path, _) in enumerate(clips):
        inputs += ["-i", str(path)]
        ms = int(at * 1000)
        filters.append(f"[{i + 1}:a]aresample=48000,adelay={ms}|{ms},volume=1.4[v{i}]")
    mix_inputs = "".join(f"[v{i}]" for i in range(len(clips)))
    total = duration(SRC)
    filters.append(f"{mix_inputs}amix=inputs={len(clips)}:normalize=0:dropout_transition=0[voice]")
    # Pad and trim the narration to the full picture so the sidechain keeps running to the end.
    filters.append(f"[voice]apad,atrim=0:{total}[voice_full]")
    filters.append("[voice_full]asplit=2[vo_out][vo_key]")
    filters.append(
        "[0:a][vo_key]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=350[pad]"
    )
    filters.append("[pad][vo_out]amix=inputs=2:weights=1 1.5:normalize=0[aout]")

    cmd = [
        FFMPEG, "-hide_banner", "-loglevel", "error", "-y", *inputs,
        "-filter_complex", ";".join(filters),
        "-map", "0:v", "-map", "[aout]",
        "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-t", str(total), str(OUT),
    ]
    subprocess.run(cmd, check=True)
    print("wrote", OUT, f"({duration(OUT):.2f}s)")


if __name__ == "__main__":
    sys.exit(main())
