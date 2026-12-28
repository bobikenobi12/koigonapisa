#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: AGPL-3.0-only
"""Recorded pictures in 256 colours or fewer, half the size: `pictures-small.py <png>…`.

A colour gives way to a commoner one only when tests/visual.spec.ts cannot tell the two apart, so a smaller
picture matches the page it was taken of to the last pixel, and a rare colour, such as the red of the logo,
is kept. (pngquant takes the average instead, and the red goes brown.)
"""
import sys

import numpy as np
from PIL import Image

# Pixelmatch's own measure of two colours; it counts a pixel from 35215 * threshold², which at 0.06 is 127.
YIQ = np.array([[0.29889531, 0.58662247, 0.11448223], [0.59597799, -0.27417610, -0.32180189], [0.21147017, -0.52261711, 0.31114694]])
WEIGHT = np.array([0.5053, 0.299, 0.1957])
LIMITS = (40, 60, 80, 110)


def smaller(path: str) -> int:
    rgb = np.asarray(Image.open(path).convert("RGB"), dtype=np.uint32)
    packed = rgb[..., 0] << 16 | rgb[..., 1] << 8 | rgb[..., 2]
    colours, index, count = np.unique(packed, return_inverse=True, return_counts=True)
    parts = np.stack([colours >> 16, colours >> 8 & 255, colours & 255], axis=1).astype(np.uint8)
    yiq = parts @ YIQ.T
    for limit in LIMITS:
        to = np.full(len(colours), -1)
        palette = []
        for c in np.argsort(-count, kind="stable"):
            if to[c] >= 0:
                continue
            # what fills a surface stays as it is
            to[c] = len(palette)
            to[(to < 0) & (count < packed.size / 1000) & ((yiq - yiq[c]) ** 2 @ WEIGHT < limit)] = len(palette)
            palette.append(parts[c])
        if len(palette) <= 256:
            out = Image.fromarray(to[index].reshape(packed.shape).astype(np.uint8))
            out.putpalette(np.array(palette, dtype=np.uint8).tobytes())
            out.save(path, optimize=True, bits=next(b for b in (1, 2, 4, 8) if len(palette) <= 1 << b))
            return len(palette)
    Image.open(path).convert("RGB").save(path, optimize=True)
    return 0


for name in sys.argv[1:]:
    print(name.rsplit("/", 1)[-1], smaller(name) or "every colour")
