#!/bin/bash
# Builds first-steps-zaxis.mp4 from recorded takes (tools/record.mjs), cards (tools/card.mjs) and `say` narration.
set -e
cd "$(dirname "$0")"
V="-c:v libx264 -preset medium -crf 20 -pix_fmt yuv420p -r 30 -an"
R1=$(ls rec/r1/*.webm); R2=$(ls rec/r2/*.webm); R3=$(ls rec/r3/*.webm); R4=$(ls rec/r4/*.webm)
ff() { nice -n 10 ffmpeg -loglevel error -y "$@"; }
# takes start recording before the page is ready; SKIP = seconds to the first sim frame (from record.mjs log)
S1=${S1:-1.2}; S2=${S2:-1.2}; S3=${S3:-1.2}; S4=${S4:-1.2}
ff -ss $S1 -t 14 -i "$R1" -vf "scale=1920:1080,fps=30" $V a1.mp4
ff -ss $(echo "$S2+3"|bc) -t 13 -i "$R2" -vf "scale=1920:1080,fps=30" $V a2.mp4
ff -loop 1 -t 12.5 -i cards/meshy.png -vf "fade=t=in:d=0.4,fade=t=out:st=12.1:d=0.4,fps=30" $V a3.mp4
ff -ss $(echo "$S3+1"|bc) -t 4 -i "$R3" -vf "scale=1920:1080,fps=30" $V a4a.mp4
ff -ss $(echo "$S3+30"|bc) -t 7 -i "$R3" -vf "scale=1920:1080,fps=30" $V a4b.mp4
ff -ss $(echo "$S4+3"|bc) -t 6.5 -i "$R4" -vf "scale=1920:1080,fps=30" $V a5.mp4
ff -loop 1 -t 4 -i cards/end.png -vf "fade=t=in:d=0.4,fps=30" $V a6.mp4
printf "file '%s'\n" a1.mp4 a2.mp4 a3.mp4 a4a.mp4 a4b.mp4 a5.mp4 a6.mp4 > list.txt
ff -f concat -safe 0 -i list.txt -c copy video.mp4
ff -i n1.aiff -i n2.aiff -i n3.aiff -i n4.aiff -i n5.aiff -i n6.aiff -filter_complex \
 "[0]adelay=400|400[a];[1]adelay=14300|14300[b];[2]adelay=27300|27300[c];[3]adelay=39800|39800[d];[4]adelay=50800|50800[e];[5]adelay=57400|57400[f];[a][b][c][d][e][f]amix=inputs=6:normalize=0,apad[o]" \
 -map "[o]" -t 61 -c:a aac -b:a 160k nar.m4a
ff -i video.mp4 -i nar.m4a -c:v copy -c:a copy -shortest first-steps-zaxis.mp4
ffprobe -v error -show_entries format=duration -of csv=p=0 first-steps-zaxis.mp4
