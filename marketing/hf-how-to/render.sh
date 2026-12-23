#!/bin/sh
# howto.html + the recordings + the narration -> the finished video, in four slices side by side
set -e
cd "$(dirname "$0")"
rm -rf frames; mkdir frames
node narr.js; python3 mix.py
ffmpeg -y -loglevel error -i narration_raw.wav -af "highpass=f=70,loudnorm=I=-16:TP=-1.5:LRA=11" -ar 48000 narration.wav
N=$(node -e 'console.log(Math.round(require("./narr.json").end * 30))'); Q=$(( (N + 3) / 4 ))
for i in 0 1 2 3; do LO=$((i * Q)) HI=$(((i + 1) * Q)) node shoot.js 30 & done; wait
[ "$(ls frames | wc -l)" -eq "$N" ] || { echo "expected $N frames, got $(ls frames | wc -l)"; exit 1; }
# encoded in the same four slices, side by side, then joined without re-encoding
for i in 0 1 2 3; do
  ffmpeg -y -loglevel error -framerate 30 -start_number $((i * Q)) -i frames/f%04d.png -frames:v $((i < 3 ? Q : N - 3 * Q)) \
    -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p -threads 2 frames/part$i.mp4 & done; wait
for i in 0 1 2 3; do echo "file 'part$i.mp4'"; done > frames/parts.txt
ffmpeg -y -loglevel error -f concat -safe 0 -i frames/parts.txt -i narration.wav -map 0:v -map 1:a -c:v copy \
  -c:a aac -b:a 192k -movflags +faststart "HF How to Submit Your Data.mp4"
