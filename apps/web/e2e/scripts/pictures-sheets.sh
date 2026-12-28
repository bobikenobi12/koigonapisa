#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: AGPL-3.0-only
#
# Contact sheets of the pictures a recording made new or changed: `pictures-sheets.sh <out> <png>…`, one
# folder for each size and theme, small enough to look through before the pictures are accepted.
set -euo pipefail
out=$1; shift
sheet() { # size and theme, width shown, height shown, how many on a sheet, files
  local look=$1 w=$2 h=$3 n=$4 from; shift 4
  [ $# -gt 0 ] || return 0
  mkdir -p "$out/$look" "$out/.small"
  from=$(identify -format '%w' "$1")
  printf '%s\n' "$@" | xargs -P 4 -I{} sh -c 'convert "$1" -gravity north -crop "$2x$(($4 * $2 / $3))+0+0" +repage -resize "$3x" "$5/$(basename "$1")"' _ {} "$from" "$w" "$h" "$out/.small"
  local small=() i
  for i in "$@"; do small+=("$out/.small/$(basename "$i")"); done
  for ((i = 0; i < ${#small[@]}; i += n)); do
    montage -font /usr/share/fonts/truetype/dejavu/DejaVuSans.ttf -label '%t' "${small[@]:i:n}" -gravity north -extent "${w}x$h" -geometry +4+4 -tile "${n}x1" -background '#8a8a8a' -pointsize 13 -quality 42 "$(printf '%s/%s/%02d.webp' "$out" "$look" $((i / n)))"
  done
  rm -r "$out/.small"
}
for theme in light dark; do
  for look in "desktop 390 800 4" "phone 312 900 5" "narrow 312 700 5" "paper 390 800 4"; do
    read -r size w h n <<< "$look"
    files=()
    for f in "$@"; do case "$f" in *-"$theme-$size".png) files+=("$f") ;; esac; done
    sheet "$size-$theme" "$w" "$h" "$n" ${files[@]+"${files[@]}"}
  done
done
du -sh "$out"/* || true
