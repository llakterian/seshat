# How the demo video was made

The video is `seshat-demo.mp4`, 98 seconds, silent, with captions. Every
frame is real captured output: no slide, no mock-up, no narration track.

## The pipeline

1. Each segment in `segments/` is a plain shell script.
2. Each one is recorded as it runs, in real time, by asciinema:
   `asciinema rec --cols 100 --rows 30 -c "bash segments/night.sh" segments/night.cast`
3. Each recording is rendered by agg, which turns a terminal recording into
   a video: `agg --theme github-dark --font-size 14 --fps-cap 15 segments/night.cast segments/night.gif`
4. `assemble.sh` normalises every segment to one size with a caption band
   reserved at the bottom, concatenates them, and applies the captions.
   `make-captions.py` reads each segment's real length, works out where it
   lands in the finished video, writes one caption text file per window, and
   prints the ffmpeg drawtext chain.

The recordings are committed alongside the scripts, so the video's source
material is part of the repository rather than a file that appeared from
nowhere.

## What the segments show

| Segment | What it is |
| --- | --- |
| intro | The crew, from the README, and the claim: the report is a proof |
| crew | The hash chain recomputed, the Gatekeeper's commits, a live Tirion call, the gate from SonarQube Cloud |
| fixes | The two findings the analyzer reported nothing on, and the fix to the store |
| night | One live crew pass: Scout, Fixer driving Tirion, Gatekeeper running SonarQube, Scribe |
| pull | `make pull-the-plug` live: crash mid-gate, resume, count what ran, ten checks |
| report | The morning report generated from the log, and the overnight run that crossed a machine reboot |
| close | The facts a viewer can check themselves |

## Reproducing it

```
python3 demo/make-captions.py   # prints the caption chain, after the segments exist
bash demo/assemble.sh           # writes seshat-demo.mp4
```

`agg` is a prebuilt binary from the asciinema project's releases and is not
committed here; the machine this was built on has it at
`nightshift/demo/agg`.