#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: AGPL-3.0-only
#
# Contact sheets of the pictures of shots.spec.ts, so that a round can be looked at without
# downloading hundreds of files: three desktop pages or five phones side by side, each cut at its
# first part, its name under it. Needs ImageMagick (the runner has it).
set -euo pipefail
cd "$(dirname "$0")/../.out"
mkdir -p sheets
sheet() { # width, width shown, height kept, how many across
  local files=(shots/"$1"-*.jpg)
  [ -e "${files[0]}" ] || return 0
  montage -label '%t' "${files[@]}" -gravity north -resize "$2x" -extent "$2x$3" -geometry +6+6 -tile "$4x1" -background '#8a8a8a' -pointsize 16 -quality 70 "sheets/$1-%02d.jpg"
}
sheet 1440 660 1240 3
sheet 390 390 1500 5
du -sh sheets
