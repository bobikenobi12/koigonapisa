#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: AGPL-3.0-only
#
# The data the pictures are taken of (e2e/baseline/data): the pointer to one certified export and the
# files of data/ the site reads besides it. Kept apart from data/, so that a new export, an act that passes the
# checklist, a lawyer's answer, a correction or a problem withheld for a day moves no picture.
#   pictures-data.sh use    put them in place of the current ones (on the runner, before the build)
#   pictures-data.sh pin    make the current ones those of the pictures (then every picture is recorded again)
set -euo pipefail
cd "$(dirname "$0")/../../../.."
kept=apps/web/e2e/baseline/data
files=(export.json curation/status.json reviews/lawyers.json reviews/lawyer-verdicts.json reviews/opinions.json registry/corrections.json registry/committees.json review/withheld.jsonl)
case "${1:-}" in
  use) from=$kept to=data ;;
  pin) from=data to=$kept ;;
  *) echo "use | pin" >&2; exit 2 ;;
esac
for f in "${files[@]}"; do
  mkdir -p "$to/$(dirname "$f")"
  cp "$from/$f" "$to/$f"
done
