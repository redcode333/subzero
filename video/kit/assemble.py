"""Assembles the storyboard demo.

1. Each segment: rendered frames (video/raw/storyboard/<id>, 15 fps) -> 30 fps clip.
2. Segments are joined with a 0.4s pencil-style wipe (xfade wipeleft). No fades.
3. Sound: narration (edge-tts en-US-AvaNeural, one line per panel), SFX generated here with ffmpeg
   (scratch, buzz, page flip), and a soft lo-fi pad ducked under the voice.
Outputs: video/subzero-storyboard.mp4 (voice) and video/subzero-storyboard-novoice.mp4.

Run: python video/kit/assemble.py     (needs: pip install edge-tts)
"""
import asyncio
import json
import pathlib
import subprocess
import sys

import edge_tts

KIT = pathlib.Path(__file__).resolve().parent
VIDEO = KIT.parent
FFMPEG = r"C:\Users\abhinav\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.1-full_build\bin\ffmpeg.exe"
FFPROBE = FFMPEG.replace("ffmpeg.exe", "ffprobe.exe")
STORY = VIDEO / "raw" / "storyboard"
WORK = KIT / "work"
VOICE = "en-US-AvaNeural"
VO_LEAD = 0.4

scenes = json.loads((KIT / "scenes.json").read_text(encoding="utf-8"))
SEGS = scenes["segments"]
T = scenes["transition"]
FPS_OUT = scenes["fps"]
RENDER_FPS = scenes["render_fps"]


def run(*args):
    subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", *args], check=True)


def duration(path):
    out = subprocess.run(
        [FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True,
    ).stdout
    return float(out.strip())


def starts():
    """Each segment's start in the joined video: offset_k = sum(dur before k) - T*k."""
    out, acc = [], 0.0
    for k, seg in enumerate(SEGS):
        out.append(0.0 if k == 0 else acc - T)
        acc += seg["dur"]
        if k > 0:
            acc -= T
    return out


def total_length():
    return sum(s["dur"] for s in SEGS) - T * (len(SEGS) - 1)


def make_segments():
    segs = []
    for seg in SEGS:
        out = WORK / f"seg-{seg['id']}.mp4"
        frames = STORY / seg["id"]
        run(
            "-framerate", str(RENDER_FPS), "-i", str(frames / "%05d.jpg"),
            "-vf", f"fps={FPS_OUT}", "-t", str(seg["dur"]),
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", str(out),
        )
        segs.append(out)
    return segs


def join(segs):
    picture = WORK / "picture.mp4"
    args = []
    for s in segs:
        args += ["-i", str(s)]
    chain = []
    prev = "[0:v]"
    offs = starts()
    for k in range(1, len(segs)):
        label = f"[x{k}]" if k < len(segs) - 1 else "[vout]"
        chain.append(f"{prev}[{k}:v]xfade=transition=wipeleft:duration={T}:offset={offs[k]:.3f}{label}")
        prev = label
    run(*args, "-filter_complex", ";".join(chain), "-map", "[vout]",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", str(picture))
    return picture


def make_sfx():
    """SFX made with ffmpeg lavfi sources only (no third-party sound files)."""
    files = {}
    specs = {
        "scratch": ("anoisesrc=d=0.45:c=white:r=48000:a=0.5",
                    "highpass=f=2500,lowpass=f=7500,tremolo=f=38:d=0.8,afade=t=out:st=0.2:d=0.25,volume=0.45"),
        "flip": ("anoisesrc=d=0.6:c=pink:r=48000:a=0.6",
                 "bandpass=f=1200:width_type=h:w=1800,afade=t=in:d=0.05,afade=t=out:st=0.2:d=0.4,volume=0.9"),
        "buzz": ("sine=frequency=110:duration=0.35:sample_rate=48000",
                 "tremolo=f=26:d=1,afade=t=out:st=0.2:d=0.15,volume=0.35"),
    }
    for name, (src, af) in specs.items():
        out = WORK / f"sfx-{name}.wav"
        run("-f", "lavfi", "-i", src, "-af", af, str(out))
        files[name] = out
    return files


def make_pad(total):
    out = WORK / "pad.wav"
    expr = ("0.035*sin(2*PI*130.8*t)+0.03*sin(2*PI*164.8*t)+0.025*sin(2*PI*196*t)"
            "+0.012*sin(2*PI*261.6*t)")
    run("-f", "lavfi", "-i", f"aevalsrc=exprs={expr}:s=48000:d={total}",
        "-af", "lowpass=f=900,tremolo=f=0.2:d=0.25,afade=t=in:d=1,afade=t=out:st=" + str(total - 2) + ":d=2",
        str(out))
    return out


async def speak(text, path):
    await edge_tts.Communicate(text, VOICE).save(str(path))


def make_voice():
    """One narration clip per panel, placed at its panel start + VO_LEAD."""
    clips = []
    offs = starts()
    for k, seg in enumerate(SEGS):
        if not seg.get("voice"):
            continue
        path = WORK / f"vo-{seg['id']}.mp3"
        asyncio.run(speak(seg["voice"], path))
        length = duration(path)
        if length > seg["dur"] - VO_LEAD:
            print(f"warning: panel {seg['id']} narration is {length:.1f}s, longer than the panel allows")
        clips.append((offs[k] + VO_LEAD, path))
    return clips


def mix(picture, out, pad, sfx_events, voice_clips, with_voice):
    total = total_length()
    inputs = ["-i", str(picture), "-i", str(pad)]
    filters = []
    labels = []
    for i, (at, path) in enumerate(sfx_events):
        inputs += ["-i", str(path)]
        ms = int(at * 1000)
        filters.append(f"[{i + 2}:a]aresample=48000,adelay={ms}|{ms}[s{i}]")
        labels.append(f"[s{i}]")
    if labels:
        filters.append(f"{''.join(labels)}amix=inputs={len(labels)}:normalize=0:dropout_transition=0[sfx]")
    else:
        filters.append(f"anullsrc=r=48000:cl=stereo:d={total}[sfx]")
    base = len(sfx_events) + 2
    if with_voice:
        vlabels = []
        for j, (at, path) in enumerate(voice_clips):
            inputs += ["-i", str(path)]
            ms = int(at * 1000)
            filters.append(f"[{base + j}:a]aresample=48000,adelay={ms}|{ms},volume=1.4[v{j}]")
            vlabels.append(f"[v{j}]")
        filters.append(f"{''.join(vlabels)}amix=inputs={len(vlabels)}:normalize=0:dropout_transition=0,"
                       f"apad,atrim=0:{total}[voice]")
        filters.append("[voice]asplit=2[vo_out][vo_key]")
        filters.append("[1:a][vo_key]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=350[pad_d]")
        filters.append("[pad_d][sfx][vo_out]amix=inputs=3:weights=1 0.8 1.5:normalize=0[aout]")
    else:
        filters.append("[1:a][sfx]amix=inputs=2:weights=1 0.8:normalize=0[aout]")
    run(*inputs, "-filter_complex", ";".join(filters), "-map", "0:v", "-map", "[aout]",
        "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-t", str(total), str(out))
    print("wrote", out, f"({total:.2f}s)")


def main():
    WORK.mkdir(exist_ok=True)
    missing = [s["id"] for s in SEGS if not (STORY / s["id"]).exists()]
    if missing:
        sys.exit(f"render first: node video/kit/render.mjs (missing {missing})")
    total = total_length()
    offs = starts()
    segs = make_segments()
    picture = join(segs)
    sfx = make_sfx()
    pad = make_pad(total)

    # SFX events: each panel's cues, plus a page-flip at every wipe.
    events = []
    for k, seg in enumerate(SEGS):
        for cue in seg.get("sfx", []):
            events.append((offs[k] + cue["at"], sfx[cue["sfx"]]))
        if k > 0:
            events.append((offs[k] + 0.05, sfx["flip"]))
    events.sort(key=lambda e: e[0])
    voice = make_voice()

    # voiceover.txt, from the same source as the audio
    lines = [f"{offs[k] + VO_LEAD:6.2f}s  [{seg['id']}] {seg['voice']}" for k, seg in enumerate(SEGS) if seg.get("voice")]
    (KIT / "voiceover.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")

    mix(picture, VIDEO / "subzero-storyboard.mp4", pad, events, voice, with_voice=True)
    mix(picture, VIDEO / "subzero-storyboard-novoice.mp4", pad, events, voice, with_voice=False)


if __name__ == "__main__":
    main()
