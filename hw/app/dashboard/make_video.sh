#!/usr/bin/env bash
# Timelapse videos (brief "ขั้นที่ 4" step 5): run ON THE RENTED BOX before `teardown`, 1 frame per second.
#   bash make_video.sh [timelapse_dir]      (default ~/evidence/evidence/live/timelapse, frames in ./frames)
# Uses the brief's ffmpeg lines as they are; only when an MP4 is over 10 MB it is redone with -crf 32
# (the brief's own fallback), then at width 960.
set -euo pipefail
DIR="${1:-$HOME/evidence/evidence/live/timelapse}"
cd "$DIR"
command -v ffmpeg >/dev/null || { echo "ffmpeg missing: apt-get install -y ffmpeg" >&2; exit 1; }
LIMIT=$((10 * 1024 * 1024))

size() { stat -c %s "$1" 2>/dev/null || stat -f %z "$1"; }

make_one() {  # $1 = train | eval
  local n
  n=$(find frames -maxdepth 1 -name "$1_[0-9][0-9][0-9][0-9].jpg" | wc -l | tr -d ' ')
  if [ "$n" -eq 0 ]; then echo "no frames/$1_*.jpg: skip $1.mp4"; return; fi
  [ -e "frames/$1_0001.jpg" ] || { echo "frames/$1_0001.jpg missing: ffmpeg needs numbering from 0001" >&2; exit 1; }
  local last
  last=$(find frames -maxdepth 1 -name "$1_[0-9][0-9][0-9][0-9].jpg" | sed 's/.*_\([0-9]*\)\.jpg/\1/' | sort -n | tail -1)
  if [ "$((10#$last))" -ne "$n" ]; then  # ffmpeg stops at the first missing number
    echo "WARNING: frames/$1_*.jpg has gaps ($n files, last $last); missing:" >&2
    for i in $(seq 1 "$((10#$last))"); do f=$(printf "frames/%s_%04d.jpg" "$1" "$i"); [ -e "$f" ] || echo "  $f" >&2; done
    echo "copy them from the Mac (\$DASH_WORK/frames) or the video ends at the first gap" >&2
  fi
  echo "$1: $n frames -> $1.mp4 ($n s at 1 fps)"
  [ "$n" -le 180 ] || echo "WARNING: $n frames > 180: $1.mp4 is longer than 3 minutes" >&2
  if [ "$1" = train ]; then
    ffmpeg -y -framerate 1 -i frames/train_%04d.jpg -vf scale=1280:-2 -c:v libx264 -crf 28 -preset slow -pix_fmt yuv420p train.mp4
  else
    ffmpeg -y -framerate 1 -i frames/eval_%04d.jpg  -vf scale=1280:-2 -c:v libx264 -crf 28 -preset slow -pix_fmt yuv420p eval.mp4
  fi
  if [ "$(size "$1.mp4")" -gt "$LIMIT" ]; then
    echo "$1.mp4 > 10 MB: -crf 32"
    ffmpeg -y -framerate 1 -i "frames/$1_%04d.jpg" -vf scale=1280:-2 -c:v libx264 -crf 32 -preset slow -pix_fmt yuv420p "$1.mp4"
  fi
  if [ "$(size "$1.mp4")" -gt "$LIMIT" ]; then
    echo "$1.mp4 still > 10 MB: width 960"
    ffmpeg -y -framerate 1 -i "frames/$1_%04d.jpg" -vf scale=960:-2 -c:v libx264 -crf 32 -preset slow -pix_fmt yuv420p "$1.mp4"
  fi
  echo "$1.mp4 $(size "$1.mp4") bytes"
}

make_one train
make_one eval
big=$(find frames -name '*.jpg' -size +150k | wc -l | tr -d ' ')
[ "$big" -eq 0 ] || echo "WARNING: $big frames are over 150 KB" >&2
