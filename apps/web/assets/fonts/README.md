<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# The fonts of the site

All under the SIL Open Font License 1.1 (texts in `licences/`), served from our own address by
`lib/fonts.ts`. Sources: `github.com/google/fonts`, folder `ofl/`.

| File | Made from | Name inside the file | Used for |
| --- | --- | --- | --- |
| `vestnik-serif.woff2` | Source Serif 4 (Adobe), variable: weight 400–700, optical size 14–48 | **Vestnik Serif** | headlines, the text of the law, figures |
| `sofia-sans.woff2` | Sofia Sans (Lettersoup, the City of Sofia), variable: weight 400–700 | Sofia Sans | the interface |
| `vestnik-mono.woff2` | IBM Plex Mono Regular (IBM) | **Vestnik Mono** | machine strings: ids, addresses, Lean |
| `space-grotesk-lockup.woff2` | Space Grotesk, weight 600, only the letters of „Alethia LABS“ | Space Grotesk | the partner's lockup |
| `card/*.ttf` | the first two, static, Bulgarian forms built in | as above | pictures for sharing (Satori does not read `locl`) |

## The names

The licence lets anyone cut a font down and serve it, with one condition (point 3): a changed copy
may not carry a **reserved font name**. Adobe reserves „Source“, IBM reserves „Plex“. A file cut down to
our letters is a changed copy, so those two are renamed, in the file and in the CSS. Sofia Sans and
Space Grotesk reserve no name and keep theirs. The copyright line of each author stays in the file
(name record 0) and in `licences/`.

## Building again

`build.py` cuts the fonts to the letters the site uses, keeps `locl` (the Bulgarian shapes of
в, г, д, ж, з, и, й, к, л, п, т, ц, ш, щ, ю appear by themselves under `lang="bg"`), renames and writes them:

    pip install fonttools brotli
    python build.py <folder with the original .ttf files> <this folder>

A letter that is not in the cut falls back to Georgia or the system's sans: add it to `build.py`.
