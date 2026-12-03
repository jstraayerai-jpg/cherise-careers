#!/usr/bin/env bash
# Extract analysable frames from the property video.
# Usage: scripts/extract_frames.sh /path/to/video.mp4 [out_dir]
#  - one frame every 2 s (overview contact sheet)
#  - scene-change keyframes (new viewpoints: fountain, archway, building, columns...)
#  - the sharpest frame of each 1-second window is approximated by keyframes + scene cuts
set -euo pipefail
in="$1"; out="${2:-frames}"
mkdir -p "$out/every2s" "$out/scenes"
ffprobe -v error -show_entries format=duration:stream=width,height,codec_name,r_frame_rate \
        -show_entries format_tags=creation_time,location,com.apple.quicktime.location.ISO6709 \
        -of default=nw=1 "$in" | tee "$out/video_metadata.txt"
ffmpeg -v error -i "$in" -vf "fps=0.5,scale='min(1600,iw)':-2" -q:v 2 "$out/every2s/f_%04d.jpg"
ffmpeg -v error -i "$in" -vf "select='gt(scene,0.30)',scale='min(1600,iw)':-2" -vsync vfr -q:v 2 "$out/scenes/s_%04d.jpg"
ffmpeg -v error -pattern_type glob -i "$out/every2s/*.jpg" -vf "scale=320:-2,tile=6x6" -frames:v 1 "$out/contact_sheet.jpg"
echo "frames: $(ls "$out/every2s" | wc -l) every-2s, $(ls "$out/scenes" | wc -l) scene changes"
