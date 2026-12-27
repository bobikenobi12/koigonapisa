#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: AGPL-3.0-only
#
# Contact sheets of the pictures of shots.spec.ts, so that a round can be looked at without
# downloading hundreds of files: three desktop pages or five phones side by side, each cut at its
# first part, its name under it. Needs ImageMagick (the runner has it).
set -euo pipefail
cd "$(dirname "$0")/../.out"
mkdir -p sheets small
sheet() { # width, width shown, height kept, how many on a sheet
  local files=(shots/"$1"-*.jpg)
  [ -e "${files[0]}" ] || return 0
  # each made small first: a hundred whole pages at once are more than ImageMagick may hold
  printf '%s\n' "${files[@]}" | xargs -P 4 -I{} sh -c 'convert "$1" -gravity north -crop "$2x$(($4 * $2 / $3))+0+0" +repage -resize "$3x" "small/$(basename "$1")"' _ {} "$1" "$2" "$3"
  files=(small/"$1"-*.jpg)
  for ((i = 0; i < ${#files[@]}; i += $4)); do
    montage -label '%t' "${files[@]:i:$4}" -gravity north -extent "$2x$3" -geometry +6+6 -tile "$4x1" -background '#8a8a8a' -pointsize 16 -quality 70 "$(printf 'sheets/%s-%02d.jpg' "$1" $((i / $4)))"
  done
}
sheet 1440 660 1240 3
sheet 390 390 1500 5
rm -r small
du -sh sheets
