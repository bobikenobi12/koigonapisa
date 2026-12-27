<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# The logo of „Кой го написа?“

A § whose lower loop has come off. How to use it: `docs/DESIGN.md`, „The logo“, and `/dizain#logo`.

| File | For |
| --- | --- |
| `symbol.svg` | the mark, 20 px and up |
| `symbol-16.svg` | the icon's cut: browser tabs and home screens, 16 px and up |
| `lockup.svg` | the mark and the name; the name is outlines, so no font is needed |

Each also as `-dark` (for dark paper), `-mono` and `-mono-dark` (one colour).

The drawing is in `src/gen.py`. To change it:

    cd src && python3 gen.py && python3 png.py

`gen.py` (only the Python standard library) writes the files here and `app/icon.svg`; `png.py` draws
`app/favicon.ico`, `app/apple-icon.png` and `public/icons/*.png` with Chrome. Then copy the paths
into `lib/logo.ts`: `tests/logo.test.ts` fails until they are the same.

The name's outlines come from Vestnik Serif (Source Serif 4, SIL OFL 1.1), which allows its letters in a logo.
