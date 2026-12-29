"""
Batch-render Coach Captain Calico's 12 core neural lip-sync MP4 clips
using a remote Google Colab A100/L4 ComfyUI WanInfiniteTalk tunnel URL.

Usage:
    C:\\VoiceAssistant\\.venv\\Scripts\\python.exe C:\\Users\\Ying\\MyChessCoach\\render_calico_colab.py https://xxxx.trycloudflare.com
"""

import subprocess
import sys
import tempfile
import time
from pathlib import Path

import soundfile as sf
from PIL import Image

sys.path.insert(0, r"C:\VoiceAssistant")
from controllers.cinema_renderer import render_cinema_video

SRC_PORTRAIT = Path(
    r"C:\Users\Ying\.gemini\antigravity\brain\6f32ded5-8af1-42ee-aadb-b01c6f08f5fe\.user_uploaded\media_1798178612118_2e67761a.png"
)
AUDIO_DIR = Path(r"C:\Users\Ying\MyChessCoach\audio\calico")
OUT_DIR = Path(r"C:\Users\Ying\MyChessCoach\video\calico")

CORE_CLIPS = [
    "intro_win",
    "intro_loss",
    "checkmate",
    "blunder",
    "mistake",
    "best",
    "turn_capture_win",
    "opp_threat",
    "opp_mistake",
    "tip_hung_piece",
    "tip_ignored_threat",
    "tip_positional",
]


def main() -> None:
    colab_url = sys.argv[1].strip() if len(sys.argv) > 1 else input("Paste Colab trycloudflare.com URL: ").strip()
    if not colab_url.startswith("http"):
        raise SystemExit("ERROR: Provide a valid https://xxxx.trycloudflare.com URL.")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        tmp_p = Path(tmp)
        portrait_sq = tmp_p / "calico_square_512.png"
        im = Image.open(SRC_PORTRAIT).convert("RGB")
        w, h = im.size
        side = min(w, h)
        left = (w - side) // 2
        top = max(0, int((h - side) * 0.12))
        im.crop((left, top, left + side, top + side)).resize((512, 512), Image.Resampling.LANCZOS).save(portrait_sq)

        for idx, name in enumerate(CORE_CLIPS, 1):
            mp3_in = AUDIO_DIR / f"{name}.mp3"
            final_mp4 = OUT_DIR / f"{name}.mp4"
            if not mp3_in.exists():
                continue
            if final_mp4.exists() and final_mp4.stat().st_size > 20000:
                print(f"[{idx}/{len(CORE_CLIPS)}] SKIP_EXISTS: {name}.mp4", flush=True)
                continue

            wav_tmp = tmp_p / f"{name}.wav"
            raw_mp4 = tmp_p / f"{name}_raw.mp4"
            subprocess.run(
                ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(mp3_in),
                 "-ar", "16000", "-ac", "1", str(wav_tmp)],
                check=True,
            )
            samples, sr = sf.read(str(wav_tmp), dtype="float32")
            t0 = time.time()
            print(f"[{idx}/{len(CORE_CLIPS)}] RENDERING {name} ({len(samples)/sr:.1f}s) on Colab GPU...", flush=True)
            render_cinema_video(
                portrait_sq,
                samples,
                sr,
                raw_mp4,
                head_id="calico",
                video_format="square",
                comfy_url=colab_url,
                ultra_hd=False,
                timeout=300.0,
            )
            subprocess.run(
                [
                    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-i", str(raw_mp4),
                    "-vf", "scale=256:256:flags=lanczos",
                    "-c:v", "libx264", "-preset", "fast", "-crf", "23", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart",
                    str(final_mp4),
                ],
                check=True,
            )
            elapsed = round(time.time() - t0, 1)
            print(f"[{idx}/{len(CORE_CLIPS)}] DONE {name}.mp4 ({final_mp4.stat().st_size // 1024} KB in {elapsed}s)", flush=True)

    print("ALL_12_CLIPS_READY! Pushing to GitHub Pages...", flush=True)
    subprocess.run(["git", "add", "video/calico"], cwd=r"C:\Users\Ying\MyChessCoach", check=True)
    subprocess.run(
        ["git", "commit", "-m", "Add 12 WanInfiniteTalk Colab neural lip-sync MP4 clips for Coach Calico"],
        cwd=r"C:\Users\Ying\MyChessCoach",
        check=True,
    )
    subprocess.run(["git", "push", "origin", "main"], cwd=r"C:\Users\Ying\MyChessCoach", check=True)
    print("DEPLOYED_TO_GITHUB_PAGES!", flush=True)


if __name__ == "__main__":
    main()
