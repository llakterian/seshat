#!/usr/bin/env bash
# Assemble the demo video from the recorded segments, with captions.
set -euo pipefail

D=/home/c0bw3b/Proj/nightshift/demo
S=$D/segments
PARTS=(intro crew fixes night pull report close)

# 1. Normalise each segment to one size and one frame rate, so the caption
#    windows line up and the final concat is clean.
for s in "${PARTS[@]}"; do
  # Scale the terminal to fit 1280 by 630 and pin it to the top of the frame,
  # leaving the bottom 90 pixels as a band that only the captions use. Without
  # that band a caption sits on top of the terminal's last line and the two
  # texts fight.
  ffmpeg -y -loglevel error -i "$S/$s.mp4" \
    -vf "scale=1280:630:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:0:color=0d1117,fps=15" \
    -c:v libx264 -pix_fmt yuv420p "$S/$s.norm.mp4"
done

# 2. Concatenate with no audio track, then let the caption pass write the
#    final file.
printf "" > "$S/concat.txt"
for s in "${PARTS[@]}"; do echo "file '$S/$s.norm.mp4'" >> "$S/concat.txt"; done
ffmpeg -y -loglevel error -f concat -safe 0 -i "$S/concat.txt" -c copy "$D/silent.mp4"

# 3. Build the caption chain from the real segment lengths and apply it.
FILTER=$(python3 "$D/make-captions.py")
ffmpeg -y -loglevel error -i "$D/silent.mp4" -vf "$FILTER" \
  -c:v libx264 -pix_fmt yuv420p -movflags +faststart -an "$D/seshat-demo.mp4"

ffprobe -v error -show_entries format=duration,size -of csv=p=0 "$D/seshat-demo.mp4"