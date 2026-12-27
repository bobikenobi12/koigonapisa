# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: AGPL-3.0-only
"""
The site's fonts, cut down to the letters it uses. Run by hand, only when an upstream font changes:

    python3 -m venv /tmp/v && /tmp/v/bin/pip install fonttools brotli
    /tmp/v/bin/python apps/web/assets/fonts/build.py <dir with the upstream .ttf files> <output dir>

Upstream files (github.com/google/fonts, directory ofl/):
    sourceserif4/SourceSerif4[opsz,wght].ttf   -> SourceSerif4.ttf
    sofiasans/SofiaSans[wght].ttf              -> SofiaSans.ttf
    ibmplexmono/IBMPlexMono-Regular.ttf        -> PlexMono.ttf
    spacegrotesk/SpaceGrotesk[wght].ttf        -> SpaceGrotesk.ttf

A subset is a Modified Version under the SIL OFL 1.1, and a Modified Version may not carry a Reserved
Font Name (condition 3). „Source“ (Adobe) and „Plex“ (IBM) are reserved, so those two are renamed
„Vestnik Serif“ and „Vestnik Mono“; the copyright and licence records stay (condition 2). Sofia Sans
and Space Grotesk reserve no name. See README.md.
"""
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

SRC, OUT = sys.argv[1], sys.argv[2]

TEXT = (
    [*range(0x20, 0x7F), 0xA0, 0xA7, 0xA9, 0xAB, 0xAD, 0xB0, 0xB1, 0xB2, 0xB3, 0xB7, 0xB9, 0xBB, 0xD7]
    + [0xE0, 0xE1, 0xE4, 0xE8, 0xE9, 0xF6, 0xFC]
    + [0x401, 0x40D, *range(0x410, 0x450), 0x451, 0x45D]
    + [0x2009, 0x2011, 0x2013, 0x2014, 0x2018, 0x2019, 0x201A, 0x201C, 0x201D, 0x201E, 0x2022, 0x2026, 0x202F, 0x2030, 0x2039, 0x203A]
    + [0x2074, 0x2075, 0x2076, 0x2077, 0x2078, 0x2079, 0x2070, 0x20AC, 0x2116, 0x2190, 0x2191, 0x2192, 0x2193, 0x2197, 0x2212, 0x2264, 0x2265]
)
# Lean source: the signs a mono font may have; the rest fall back to the system's
LEAN = [0x3B1, 0x3B2, 0x3B3, 0x3BB, 0x3C3, 0x2115, 0x2200, 0x2203, 0x2208, 0x2227, 0x2228, 0x2260, 0x22A2, 0x27E8, 0x27E9, 0xAC, 0x21A6, 0x2194]
FEATURES = ["locl", "kern", "ccmp", "mark", "mkmk", "calt", "liga", "lnum", "tnum", "pnum"]


def cut(font, unicodes=None, text=None, features=FEATURES):
    o = subset.Options()
    o.layout_features = features
    o.layout_scripts = ["*"]
    o.name_IDs = ["*"]
    o.name_languages = [0x409]
    o.notdef_outline = True
    o.hinting = False
    s = subset.Subsetter(o)
    s.populate(unicodes=unicodes or [], text=text or "")
    s.subset(font)


def rename(font, family, note):
    """A name of our own in every record that names the font; copyright (0) and licence (13, 14) kept."""
    ps = family.replace(" ", "")
    n = font["name"]
    for i in (7, 8, 9, 10, 11, 12, 16, 17, 18, 21, 22, 25):
        n.removeNames(nameID=i)
    for i, v in {1: family, 2: "Regular", 3: f"{ps};koigonapisa.bg", 4: family, 6: f"{ps}-Regular", 10: note}.items():
        n.setName(v, i, 3, 1, 0x409)
    if "fvar" in font:
        font["fvar"].instances = []
    n.names = [r for r in n.names if r.nameID == 0 or not any(w in str(r) for w in ("Source", "Plex"))]


def save(font, name):
    font.flavor = "woff2"
    p = os.path.join(OUT, name)
    font.save(p)
    print(f"{name}: {os.path.getsize(p) / 1024:.1f} KB")


f = TTFont(f"{SRC}/SourceSerif4.ttf")
cut(f, TEXT)
f = instancer.instantiateVariableFont(f, {"wght": (400, 400, 700), "opsz": (14, 20, 48)})
rename(f, "Vestnik Serif", "A renamed subset, modified for koigonapisa.bg.")
save(f, "vestnik-serif.woff2")

f = TTFont(f"{SRC}/SofiaSans.ttf")
cut(f, TEXT)
f = instancer.instantiateVariableFont(f, {"wght": (400, 400, 700)})
save(f, "sofia-sans.woff2")

f = TTFont(f"{SRC}/PlexMono.ttf")
cut(f, TEXT + LEAN)
rename(f, "Vestnik Mono", "A renamed subset, modified for koigonapisa.bg.")
save(f, "vestnik-mono.woff2")

# only the words „Alethia LABS“ of the partner's lockup in the footer
f = TTFont(f"{SRC}/SpaceGrotesk.ttf")
cut(f, text="Alethia LABS", features=["kern"])
f = instancer.instantiateVariableFont(f, {"wght": 600})
save(f, "space-grotesk-lockup.woff2")


def bulgarian(font):
    """For share cards (Satori knows no lang): the Bulgarian forms become the default ones, no GSUB."""
    gsub = font["GSUB"].table
    cyrl = next(r.Script for r in gsub.ScriptList.ScriptRecord if r.ScriptTag == "cyrl")
    bgr = next((r.LangSys for r in cyrl.LangSysRecord if r.LangSysTag == "BGR "), None)
    swap = {}
    for i in bgr.FeatureIndex if bgr else []:
        rec = gsub.FeatureList.FeatureRecord[i]
        if rec.FeatureTag == "locl":
            for k in rec.Feature.LookupListIndex:
                for st in gsub.LookupList.Lookup[k].SubTable:
                    swap.update(getattr(getattr(st, "ExtSubTable", st), "mapping", {}))
    for t in font["cmap"].tables:
        for cp, g in t.cmap.items():
            t.cmap[cp] = swap.get(g, g)
    del font["GSUB"]


# static TTFs for lib/og-card.tsx
os.makedirs(os.path.join(OUT, "card"), exist_ok=True)
for src, family, axes, name in (
    ("SourceSerif4", "Vestnik Serif", {"wght": 640, "opsz": 40}, "vestnik-serif-640.ttf"),
    ("SofiaSans", "", {"wght": 400}, "sofia-sans-400.ttf"),
    ("SofiaSans", "", {"wght": 650}, "sofia-sans-650.ttf"),
):
    f = TTFont(f"{SRC}/{src}.ttf")
    cut(f, TEXT)
    f = instancer.instantiateVariableFont(f, axes)
    if family:
        rename(f, family, "A renamed subset, modified for koigonapisa.bg.")
    bulgarian(f)
    p = os.path.join(OUT, "card", name)
    f.save(p)
    print(f"card/{name}: {os.path.getsize(p) / 1024:.1f} KB")
