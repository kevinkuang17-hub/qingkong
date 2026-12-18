#!/bin/sh
# Run on the host with FFmpeg. Only ingest trusted feeds you may distribute.
set -eu
id=${1:?Usage: ./ingest.sh channel-id input}
input=${2:?Expected a readable file or input URL}
case "$id" in
 cctv[1-9]|cctv1[0-7]|jade|pearl|rthk31|macau|info|gdsports|gdtv|sztv|phoenix|phoenixnews|rthk32|tdmsports|tdmshow|tdmsat|hunan|zhejiang|jiangsu|beijing|dragon|gdnews|gdzj|gdmovie|gdkids|gdshow|gdedu|gztv|sichuan|bbcnews|dwenglish|euronews|nhkworld|trtworld|cgtn) ;;
 *) echo '未知频道编号' >&2; exit 1 ;;
esac
dir="$(dirname "$0")/feeds/$id"
mkdir -p "$dir"
exec ffmpeg -nostdin -hide_banner -loglevel error -re -i "$input" \
 -map 0:v:0 -map '0:a:0?' -c:v libx264 -preset veryfast -pix_fmt yuv420p \
 -force_key_frames 'expr:gte(t,n_forced*4)' -c:a aac -ar 48000 \
 -f hls -hls_time 4 -hls_list_size 8 -hls_start_number_source epoch \
 -hls_flags delete_segments+temp_file+independent_segments \
 -hls_segment_filename "$dir/part_%d.ts" "$dir/index.m3u8"
