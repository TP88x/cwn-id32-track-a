#!/usr/bin/env bash
# Convert evidence videos (*.webm named TC-<id>.webm) to GIFs within the limits of TEST-PLAN 2.2:
#   10 fps · width 960 px · ≤ 20 s (last 20 s) · ≤ 3 MB per file · total ≤ 80 MB
# usage: test/e2e/tools/to-gif.sh [IN_DIR_or_FILE ...] [-o OUT_DIR]
#   default IN  = test/e2e/test-results/evidence-video   (written by helpers.ts auto fixture)
#   default OUT = evidence/gif   (relative to app/)
# Fallback when a GIF > 3 MB: max_colors 64 → last 12 s → 8 fps / 32 colors.
set -euo pipefail
APP="$(cd "$(dirname "$0")/../../.." && pwd)"
OUT="$APP/evidence/gif"
INS=()
while [ $# -gt 0 ]; do
  case "$1" in
    -o) OUT="$2"; shift 2 ;;
    *) INS+=("$1"); shift ;;
  esac
done
[ ${#INS[@]} -eq 0 ] && INS=("$APP/test/e2e/test-results/evidence-video")
mkdir -p "$OUT"
MAX=$((3 * 1024 * 1024)); TOTAL_MAX=$((80 * 1024 * 1024))

conv() { # in out secs fps colors
  ffmpeg -loglevel error -y -sseof "-$3" -i "$1" \
    -vf "fps=$4,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=$5:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" \
    -r "$4" "$2"
}

files=()
for p in "${INS[@]}"; do
  if [ -d "$p" ]; then while IFS= read -r f; do files+=("$f"); done < <(find "$p" -name 'TC-*.webm' | sort)
  else files+=("$p"); fi
done
[ ${#files[@]} -eq 0 ] && { echo "no TC-*.webm found in ${INS[*]}"; exit 1; }

fail=0
for f in "${files[@]}"; do
  id="$(basename "$f" .webm)"; g="$OUT/$id.gif"
  conv "$f" "$g" 20 10 96
  [ "$(stat -c%s "$g")" -gt $MAX ] && conv "$f" "$g" 20 10 64
  [ "$(stat -c%s "$g")" -gt $MAX ] && conv "$f" "$g" 12 10 64
  [ "$(stat -c%s "$g")" -gt $MAX ] && conv "$f" "$g" 12 10 32
  sz=$(stat -c%s "$g")
  dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$g" 2>/dev/null || echo "?")
  w=$(ffprobe -v error -select_streams v:0 -show_entries stream=width -of csv=p=0 "$g" 2>/dev/null || echo "?")
  flag=OK; [ "$sz" -gt $MAX ] && { flag=OVER-3MB; fail=1; }
  printf '%-14s %8d B  %5ss  w=%s  %s\n' "$id" "$sz" "$dur" "$w" "$flag"
done
total=$(find "$OUT" -name 'TC-*.gif' -printf '%s\n' | awk '{s+=$1} END {print s+0}')
echo "total $(find "$OUT" -name 'TC-*.gif' | wc -l) GIF = $total B (limit $TOTAL_MAX)"
[ "$total" -gt $TOTAL_MAX ] && { echo "TOTAL OVER 80 MB"; fail=1; }
exit $fail
