"""Builds video/subzero-demo.mp4 from video/raw (the newest recording) and scenes.json.

Cards are drawn with ffmpeg drawtext, the take is the Playwright recording, captions have a black
box with a yellow shadow, every segment fades in and out, and an ambient pad is added.
Run: python video/kit/build.py
"""
import json
import pathlib
import shutil
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve().parent
VIDEO = HERE.parent.parent
FFMPEG = r"C:\Users\abhinav\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.1-full_build\bin\ffmpeg.exe"
TEXT = HERE / "text"
TMP = HERE / "tmp"
FADE = 0.3
# ffmpeg filter options cannot hold a drive colon cleanly, so the font and text files are
# referenced by relative paths and ffmpeg runs from the kit folder.
shutil.copyfile(r"C:\Windows\Fonts\arialbd.ttf", HERE / "arialbd.ttf")
FONT = "arialbd.ttf"

scenes = json.loads((HERE / "scenes.json").read_text(encoding="utf-8"))
W, H = scenes["size"]
FPS = scenes["fps"]
TEXT.mkdir(exist_ok=True)
TMP.mkdir(exist_ok=True)


def ff(*args):
    cmd = [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", *args]
    subprocess.run(cmd, check=True, cwd=HERE)


def text_file(name, text):
    path = TEXT / f"{name}.txt"
    path.write_text(text, encoding="utf-8")
    return path.relative_to(HERE).as_posix()


def newest_take():
    takes = sorted((VIDEO / "raw").glob("*.webm"), key=lambda p: p.stat().st_mtime)
    if not takes:
        sys.exit("no recording in video/raw - run video/film.mjs first")
    return takes[-1]


def build_card(seg, out):
    dur = seg["dur"]
    total = sum(line["size"] * 1.3 for line in seg["lines"])
    y = (H - total) / 2
    filters = []
    for i, line in enumerate(seg["lines"]):
        f = text_file(f"{seg['id']}-{i}", line["text"])
        filters.append(
            f"drawtext=fontfile={FONT}:textfile={f}:fontsize={line['size']}"
            f":fontcolor={line['color']}:x=(w-text_w)/2:y={int(y)}"
        )
        y += line["size"] * 1.3
    filters.append(f"fade=t=in:st=0:d={FADE},fade=t=out:st={dur - FADE}:d={FADE}")
    ff(
        "-f", "lavfi", "-i", f"color=c={seg['bg']}:s={W}x{H}:r={FPS}:d={dur}",
        "-vf", ",".join(filters),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", str(out),
    )


def build_take(seg, src, out):
    dur = seg["dur"]
    filters = [f"scale={W}:{H},fps={FPS}"]
    for i, cap in enumerate(seg.get("captions", [])):
        f = text_file(f"cap-{i}", cap["text"])
        a, b = cap["at"], cap["at"] + cap["dur"]
        filters.append(
            f"drawtext=fontfile={FONT}:textfile={f}:fontsize=46:fontcolor=white"
            f":box=1:boxcolor=black@0.92:boxborderw=22"
            f":shadowcolor=0xffd23f:shadowx=6:shadowy=6"
            f":x=(w-text_w)/2:y=h-150:enable='between(t,{a},{b})'"
        )
    for i, ov in enumerate(seg.get("overlays", [])):
        f = text_file(f"ov-{i}", ov["text"])
        a, b = ov["at"], ov["at"] + ov["dur"]
        filters.append(
            f"drawtext=fontfile={FONT}:textfile={f}:fontsize=120:fontcolor=0x111111"
            f":box=1:boxcolor=0xffd23f:boxborderw=40:borderw=0"
            f":x=(w-text_w)/2:y=(h-text_h)/2:enable='between(t,{a},{b})'"
        )
    filters.append(f"fade=t=in:st=0:d={FADE},fade=t=out:st={dur - FADE}:d={FADE}")
    ff(
        "-i", str(src), "-t", str(dur), "-vf", ",".join(filters),
        "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", str(out),
    )


def main():
    src = newest_take()
    print("take:", src.name)
    parts = []
    total = 0.0
    for i, seg in enumerate(scenes["segments"]):
        out = TMP / f"{i:02d}-{seg['id']}.mp4"
        if seg["type"] == "card":
            build_card(seg, out)
        else:
            build_take(seg, src, out)
        parts.append(out)
        total += seg["dur"]
        print(f"  {seg['id']}: {seg['dur']}s")

    listing = TMP / "concat.txt"
    listing.write_text("".join(f"file '{p.as_posix()}'\n" for p in parts), encoding="utf-8")
    picture = TMP / "picture.mp4"
    ff("-f", "concat", "-safe", "0", "-i", str(listing), "-c", "copy", str(picture))

    # Ambient pad: three low sines under the picture, faded in and out.
    pad = (
        f"aevalsrc=0.05*sin(2*PI*110*t)+0.035*sin(2*PI*165*t)+0.025*sin(2*PI*220*t)"
        f":s=48000:d={total}"
    )
    final = VIDEO / "subzero-demo.mp4"
    ff(
        "-i", str(picture), "-f", "lavfi", "-i", pad,
        "-af", f"afade=t=in:d=1,afade=t=out:st={total - 1.5}:d=1.5",
        "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "128k",
        "-shortest", str(final),
    )
    print("wrote", final, f"({total:.2f}s)")


if __name__ == "__main__":
    main()
