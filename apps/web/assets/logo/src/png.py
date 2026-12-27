# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: CC0-1.0
"""The PNG and ICO files, drawn by a headless Chrome (CHROME=path/to/chrome when it is not the Mac's)."""
import os, struct, subprocess, tempfile
from gen import INK, PAPER, RED, WEB, mark

CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")


def draw(size, share, small=False, radius=0):
    """The mark on paper: `share` is its height as a part of the picture."""
    s = size * share
    at = (size - s) / 2
    body = f'<rect width="{size}" height="{size}" rx="{radius}" fill="{PAPER[0]}"/><g transform="translate({at} {at}) scale({s / 32})">{mark(INK[0], RED[0], small)}</g>'
    with tempfile.TemporaryDirectory() as tmp:
        with open(f"{tmp}/a.html", "w") as f:
            f.write(f'<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" style="display:block">{body}</svg>')
        subprocess.run([CHROME, "--headless=new", "--hide-scrollbars", "--default-background-color=00000000", "--force-device-scale-factor=1", f"--user-data-dir={tmp}/profile", f"--window-size={size},{size}", f"--screenshot={tmp}/a.png", f"file://{tmp}/a.html"], check=True, capture_output=True)
        with open(f"{tmp}/a.png", "rb") as f:
            return f.read()


def ico(frames):
    """An .ico of PNG frames: [(size, png)]"""
    head, at = struct.pack("<HHH", 0, 1, len(frames)), 6 + 16 * len(frames)
    for size, png in frames:
        head += struct.pack("<BBBBHHII", size, size, 0, 0, 1, 32, len(png), at)
        at += len(png)
    return head + b"".join(png for _, png in frames)


def write(name, data):
    with open(f"{WEB}/{name}", "wb") as f:
        f.write(data)


if __name__ == "__main__":
    # on a paper tile: this one cannot follow a dark tab
    write("app/favicon.ico", ico([(16, draw(16, 14 / 16, True, 2)), (32, draw(32, 26 / 32, False, 4)), (48, draw(48, 40 / 48, False, 6))]))
    write("app/apple-icon.png", draw(180, 0.68))  # iOS rounds the corners itself
    write("public/icons/icon-192.png", draw(192, 0.76))
    write("public/icons/icon-512.png", draw(512, 0.76))
    write("public/icons/maskable-512.png", draw(512, 0.56))  # inside the safe circle, 80 %
