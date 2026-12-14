#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
source .venv/bin/activate
export OPENBLAS_NUM_THREADS=1
python fonts.py
dest=preview
fps=15
res=854,480
if [[ ${1:-} == final ]]; then dest=clips; fps=60; res=1920,1080; fi
mkdir -p "$dest"
render_scene(){
  manim -v ERROR --progress_bar none --media_dir "media/$dest/$1" -r "$res" --fps "$fps" film.py "$1" > "$dest/$1.log" 2>&1 || { tail -20 "$dest/$1.log"; return 1; }
  file=$(find "media/$dest/$1/videos" -name "$1.mp4" | head -1)
  ffmpeg -loglevel error -y -i "$file" -vf "tpad=stop_mode=clone:stop_duration=1" -t "$2" -threads 3 -pix_fmt yuv420p -c:v libx264 -crf 15 -preset veryfast -movflags +faststart "$dest/$1.mp4" || return 1
  echo "$1 ready"
}
export dest fps res
export -f render_scene
scenes='Exposure 20.38
Brand 11.84
SignIn 24.58
Prove 38.91
Separation 29.68
Result 17.96
Finale 10.39'
echo "$scenes" | grep -E "${2:-.}" | xargs -n2 -P4 bash -c 'render_scene "$@"' _
echo "$scenes" | awk '{print "file " $1 ".mp4"}' > "$dest/order.txt"
if [[ -z ${2:-} ]]; then
  ffmpeg -loglevel error -y -f concat -i "$dest/order.txt" -c copy -movflags +faststart "$dest/../$(if [[ $dest == clips ]]; then echo Vouch; else echo preview/Vouch; fi).mp4"
fi
