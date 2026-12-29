"""Render Last Toll captions as short UI samples with Piper and FFmpeg.

lua scripts/last-toll/voice-cues.lua | python scripts/last-toll/voices.py en_GB-vctk-medium.onnx ffmpeg [cue IDs...]
"""
import json
from pathlib import Path
import subprocess
import sys

import numpy as np
import onnxruntime as ort
from piper_tts import PiperConfig, PiperVoice, SynthesisConfig

# Speaker IDs in Piper's VCTK model. Pitch factors are applied before fitting
# to the caption window. Keep the Assessor's filtered voice intelligible.
CAST = {
    "Mara": (39, 1), "Pip": (34, 1.14), "Nel": (90, 1), "Malachor": (82, .97),
    "Senn": (80, .97), "Assessor": (13, .93), "Clerk": (95, 1),
    "Plumb": (61, 1), "Kite": (17, 1), "Child": (40, 1.13),
    "Passenger": (85, 1), "Dockmaster": (97, 1), "Cathedral": (25, .95),
}
OUT = Path(__file__).resolve().parents[2] / "mutators/last-toll/sounds/zzz_lt_voice"


def render(voice, ffmpeg, cue, duration, speaker, text):
    name = speaker.split("/")[0].split()
    role, = [role for role in CAST if role in name]
    sid, pitch = CAST[role]
    settings = SynthesisConfig(speaker_id=sid, sentence_silence=.08, length_scale=1.03)
    pcm = np.concatenate([chunk.audio_float_array for chunk in voice.synthesize(text, settings)])
    rate = voice.config.sample_rate
    # Trim only the outside edges. Preserve breaths and all internal pauses.
    active = np.flatnonzero(abs(pcm) > .008)
    pcm = pcm[max(0, active[0]-int(.045*rate)):active[-1]+int(.09*rate)]
    speed = max(1, len(pcm)/(rate*pitch*(duration-.25)))
    filters = [f"aresample={rate}", "highpass=f=85", "afftdn=nf=-42:nr=10:gs=5"]
    if role == "Assessor":
        filters += ["lowpass=f=4200", "aecho=0.8:0.8:28:0.21"]
    if speed > 1:
        filters.append(f"atempo={speed}")
    filters.extend(["loudnorm=I=-17:TP=-2:LRA=7", f"aresample={rate}", "afade=t=in:d=0.008",
                    "areverse", "afade=t=in:d=0.01", "areverse"])
    subprocess.run([ffmpeg, "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(round(rate*pitch)),
                    "-ac", "1", "-i", "-", "-af", ",".join(filters), "-c:a", "libvorbis",
                    "-q:a", "5", str(OUT / (cue+".ogg"))], input=pcm.astype("<f4").tobytes(), check=True)
    print(f"{cue} {role} {speed:.2f}x")


def main():
    model, ffmpeg, *selection = sys.argv[1:]
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    session = ort.InferenceSession(model, sess_options=options, providers=["CPUExecutionProvider"])
    voice = PiperVoice(session, PiperConfig.from_dict(json.loads(Path(model+".json").read_text())))
    OUT.mkdir(parents=True, exist_ok=True)
    for line in sys.stdin:
        cue, duration, speaker, text = line.rstrip().split("\t")
        if not selection or cue in selection:
            render(voice, ffmpeg, cue, float(duration), speaker, text)


if __name__ == "__main__":
    main()
