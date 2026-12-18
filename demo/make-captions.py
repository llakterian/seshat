"""Write the caption tracks for the demo video and print the ffmpeg filter.

Reads each segment's real length, works out where each one lands in the
concatenated video, writes one caption text file per window, and prints a
drawtext chain ffmpeg can apply in a single pass.
"""
import subprocess
import sys
from pathlib import Path

D = Path("/home/c0bw3b/Proj/nightshift/demo")
S = D / "segments"
C = D / "captions"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
ORDER = ["intro", "crew", "fixes", "night", "pull", "report", "close"]


def duration(name: str) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(S / f"{name}.norm.mp4")],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    return float(out)


offsets = {}
t = 0.0
for name in ORDER:
    offsets[name] = t
    t += duration(name)

# segment, seconds after the segment starts, seconds it holds, caption key
CAPTIONS = [
    ("intro", 1.0, 8.0, "c1a"),
    ("intro", 11.0, 6.0, "c1b"),
    ("crew", 0.5, 10.0, "c2a"),
    ("crew", 12.0, 11.0, "c2b"),
    ("fixes", 0.5, 8.0, "c2c"),
    ("night", 1.0, 14.0, "c3"),
    ("pull", 0.5, 9.0, "c4"),
    ("report", 0.5, 15.0, "c5"),
    ("close", 0.5, 12.0, "c6"),
]

TEXT = {
    "c1a": "An overnight crew keeps a small repository honest.",
    "c1b": "The morning report is a proof of the night, not a claim about it.",
    "c2a": "Every step lands in a hash chained log. Every accepted fix is one commit.",
    "c2b": "The Fixer drove Tirion headlessly. The quality gate is green.",
    "c2c": "The gate's analyzer reported zero issues and zero hotspots. The crew found it anyway.",
    "c3": "Live: Scout finds a stale claim, Fixer drives Tirion, Gatekeeper runs SonarQube and commits.",
    "c4": "Pull the plug: crash a run mid-gate, resume, and count that nothing finished ran twice.",
    "c5": "Seven cycles, a machine reboot, and the run continued. The chain still verifies.",
    "c6": "github.com/llakterian/seshat. Every number here recomputes from the log.",
}

C.mkdir(parents=True, exist_ok=True)
filters = []
for segment, start, hold, key in CAPTIONS:
    (C / f"{key}.txt").write_text(TEXT[key])
    a = offsets[segment] + start
    b = a + hold
    filters.append(
        f"drawtext=fontfile={FONT}:textfile={C / (key + '.txt')}:expansion=none:fontsize=27:"
        f"fontcolor=white:borderw=2:bordercolor=black:box=1:boxcolor=black@0.9:boxborderw=14:"
        f"x=(w-text_w)/2:y=648:enable='between(t,{a:.2f},{b:.2f})'"
    )

print(f"total {t:.1f}s; segments " + ", ".join(f"{k}={v:.1f}" for k, v in offsets.items()), file=sys.stderr)
print(",".join(filters))