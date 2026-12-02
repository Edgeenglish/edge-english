#!/bin/bash
# Using_the_LMS.mp4 12/2 수정판 만들기 (H26(231) ⑤)
# 원본: Drive 'Using_the_LMS.mp4'(1izfBWqscqsTYLeUCjxrRrABG9HK7-Ps0, 1280x720 30fps, 장면 사이 클릭음만) 를 old.mp4 로 받아 둠
# 바꾼 것: 41~46초 'Next, …' 카드 → next.png (이메일 답장), 79초('After class' 카드 앞)에 diff.png 8초 끼움(수업 노트 ≠ LMS 기록)
# 사용: bash build.sh old.mp4 out.mp4   (같은 폴더에서 node shot.js $PWD/cards.html $PWD 로 next.png·diff.png 먼저 만듦)
set -e
IN=$1; OUT=$2
ffmpeg -v error -y -i "$IN" -loop 1 -t 5 -framerate 30 -i next.png -loop 1 -t 8 -framerate 30 -i diff.png -filter_complex "\
[0:v]trim=0:41,setpts=PTS-STARTPTS,format=yuv420p[v1];[1:v]fps=30,format=yuv420p,setsar=1,fade=in:st=0:d=0.35[v2];[0:v]trim=46:79,setpts=PTS-STARTPTS,format=yuv420p[v3];[2:v]fps=30,format=yuv420p,setsar=1,fade=in:st=0:d=0.35[v4];[0:v]trim=start=79,setpts=PTS-STARTPTS,format=yuv420p[v5];\
[0:a]atrim=0:79,asetpts=PTS-STARTPTS[a1];[0:a]atrim=41:41.12,asetpts=PTS-STARTPTS,apad=whole_dur=8[a2];[0:a]atrim=start=79,asetpts=PTS-STARTPTS[a3];\
[v1][v2][v3][v4][v5]concat=n=5:v=1:a=0[v];[a1][a2][a3]concat=n=3:v=0:a=1[a]" -map "[v]" -map "[a]" -c:v libx264 -preset veryslow -tune stillimage -crf 20 -r 30 -pix_fmt yuv420p -c:a aac -b:a 48k -ac 1 -movflags +faststart "$OUT"
