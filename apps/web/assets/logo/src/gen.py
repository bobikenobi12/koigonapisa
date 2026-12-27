# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: CC0-1.0
"""Every SVG of the logo, from two drawings (../README.md). Run: python3 gen.py && python3 png.py

The mark is drawn on a 32 grid as strokes: BODY is the ink §, LOOP the lower loop that came off.
The same two paths are in lib/logo.ts, for the bar and the share cards; tests/logo.test.ts compares them.
"""
import os
from glyphs import Font

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.dirname(HERE)
WEB = os.path.dirname(os.path.dirname(OUT))
F = Font(f"{WEB}/assets/fonts/card/vestnik-serif-640.ttf")

# from 20 px up
BODY = "M21.59 6.37C20.8 3.92 18.84 2.65 16 2.65C12.57 2.65 10.12 4.31 10.12 7.06C10.12 11.76 21.88 10.19 21.88 14.8C21.88 17.64 19.43 18.82 16.49 17.74C12.77 16.37 10.12 14.5 10.12 11.66C10.12 10.49 10.81 9.31 11.88 8.62"
LOOP = "M19.99 22.18C20.96 22.74 21.57 23.54 21.7 24.51C22.09 27.23 19.77 29.04 16.47 29.5C13.56 29.91 11.44 28.92 10.33 26.7"
WIDTH = 3.5
# for 16 px, where 2 units are one pixel: wider, a clearer waist, exactly one empty pixel row at the break
BODY16 = "M23 5.4C21.4 2.8 19 2 16 2C11.6 2 9 3 9 5C9 7 12 7.6 16 9C20 10.4 23 11.6 23 14C23 16.8 20 18 16 18C12 18 9 16.8 9 14C9 11.4 10.6 9.8 13.4 8.3"
LOOP16 = "M23 22V24.4C23 28 20.6 30 16 30C11.6 30 9.6 28.6 8.6 25.4"
WIDTH16 = 3.8

INK, RED, PAPER = ("#14171c", "#edede7"), ("#c0141b", "#ff7a6e"), ("#fafaf8", "#121417")  # globals.css, light and dark
XMLNS = 'xmlns="http://www.w3.org/2000/svg"'


def mark(ink, red, small=False):
    a, b, w = (BODY16, LOOP16, WIDTH16) if small else (BODY, LOOP, WIDTH)
    return f'<g fill="none" stroke-width="{w}"><path stroke="{ink}" d="{a}"/><path stroke="{red}" d="{b}"/></g>'


def svg(w, h, body):
    return f'<svg {XMLNS} viewBox="0 0 {w} {h}" width="{w}" height="{h}">{body}</svg>\n'


KERN = {"Ко": -20, "го": -10}


def word(text, x, y, size):
    """The name as outlines (no font is needed to show it) and where it ends."""
    k, d = size / F.upm, ""
    for i, ch in enumerate(text):
        d += "" if ch == " " else F.path(ch, x, y, k)
        x += (F.adv(ch) + KERN.get(text[i : i + 2], 0) - 22) * k
    return d, x


def lockup(ink, red):
    # the § stands on the line of the name, the loop falls below it
    d, end = word("Кой го написа?", 29, 24.4, 30)
    return svg(round(end + 2), 40, f'<g transform="translate(-6.5 .6) scale(1.2)">{mark(ink, red)}</g><path fill="{ink}" d="{d}"/>')


def write(name, text):
    with open(name, "w") as f:
        f.write(text)


if __name__ == "__main__":
    for suffix, ink, red in (("", INK[0], RED[0]), ("-dark", INK[1], RED[1]), ("-mono", INK[0], INK[0]), ("-mono-dark", INK[1], INK[1])):
        write(f"{OUT}/symbol{suffix}.svg", svg(32, 32, mark(ink, red)))
        write(f"{OUT}/symbol-16{suffix}.svg", svg(32, 32, mark(ink, red, True)))
        write(f"{OUT}/lockup{suffix}.svg", lockup(ink, red))
    # the browser tab: the cut for 16 px, in the colours of the system's theme
    style = f"<style>.i{{stroke:{INK[0]}}}.r{{stroke:{RED[0]}}}@media(prefers-color-scheme:dark){{.i{{stroke:{INK[1]}}}.r{{stroke:{RED[1]}}}}}</style>"
    write(f"{WEB}/app/icon.svg", svg(32, 32, style + f'<g fill="none" stroke-width="{WIDTH16}"><path class="i" d="{BODY16}"/><path class="r" d="{LOOP16}"/></g>'))
