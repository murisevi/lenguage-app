import argparse
import io
import json
import subprocess
import sys
import wave
from pathlib import Path

import imageio_ffmpeg
import numpy as np
from supertonic import TTS


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true", help="Replace existing neural audio")
    args = parser.parse_args()
    clips = json.loads(sys.stdin.buffer.read())
    output = Path("apps/web/public")
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    model = TTS(model="supertonic-3", intra_op_num_threads=4)
    voices = {}
    for clip in clips:
        voice_id = clip.get("voice", "F1")
        if voice_id not in voices:
            voices[voice_id] = model.get_voice_style(voice_id)
        voice = voices[voice_id]
        target = output / clip["url"].lstrip("/")
        if target.is_file() and not args.force:
            continue
        # Keep punctuation that conveys phrasing. End fragments without an ellipsis.
        text = clip["text"].rstrip("…")
        np.random.seed(0)
        samples, duration = model.synthesize(text, voice_style=voice, lang="da", speed=clip.get("speed", 1.0))
        samples = samples.ravel()[:round(float(duration[0]) * model.sample_rate)]
        speech = np.flatnonzero(np.abs(samples) >= 0.005)
        if not len(speech) or np.max(np.abs(samples)) < 0.01:
            raise ValueError(f"No audible speech for {text!r}")
        # Remove the model's leading/trailing silence without squeezing pauses between words.
        start = max(0, speech[0] - round(0.07 * model.sample_rate))
        end = speech[-1] + round(0.13 * model.sample_rate)
        samples = samples[start:end]

        pcm = io.BytesIO()
        with wave.open(pcm, "wb") as wav:
            wav.setparams((1, 2, model.sample_rate, 0, "NONE", "not compressed"))
            wav.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())

        target.parent.mkdir(parents=True, exist_ok=True)
        temporary = target.with_suffix(".tmp.mp3")
        subprocess.run(
            [ffmpeg, "-loglevel", "error", "-y", "-i", "pipe:0",
             "-c:a", "libmp3lame", "-b:a", "64k", str(temporary)],
            input=pcm.getvalue(), check=True,
        )
        temporary.replace(target)
        print(f"{target.name}: {len(samples) / model.sample_rate:.2f}s", flush=True)


if __name__ == "__main__":
    main()
