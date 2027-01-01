# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Plain text of an RTF document (parliament.bg serves bills as RTF).

Enough of RTF for Word's output: groups, the destinations to skip (font and colour
tables, styles, document info, pictures, ``{\\*…}``), paragraph and line breaks,
``\\'hh`` bytes in the code page of the font they are set in (``\\fcharsetN`` of the font
table; else the document's, ``\\ansicpg``, Windows-1251 by default), ``\\uN`` characters with
their ``\\ucN`` fallbacks, and the characters RTF names by a word (``\\endash``).

The font matters: „чл. 143я¹¹“ has its superscripts as the bytes B9 B9 in a Western font,
which in Windows-1251 read „чл. 143я№№“ (bill 50-402-01-2). And a dash written
``\\endash`` is a character, not a command to pass over: „такива – данъчно“ (bill
52-602-01-10, § 18).
"""

from __future__ import annotations

import re

_TOKEN = re.compile(
    rb"\\([a-zA-Z]+)(-?\d+)? ?|\\'([0-9a-fA-F]{2})|\\(.)|([{}])|[\r\n]+|([^\\{}\r\n]+)"
)
_SKIP = {
    b"fonttbl", b"colortbl", b"stylesheet", b"info", b"pict", b"listtable",
    b"listoverridetable", b"rsidtbl", b"generator", b"xmlnstbl", b"themedata",
    b"colorschememapping", b"datastore", b"latentstyles", b"header", b"footer",
    b"headerl", b"headerr", b"footerl", b"footerr", b"object", b"fldinst",
}  # fmt: skip
_BREAK = {
    b"par": "\n",
    b"line": "\n",
    b"sect": "\n",
    b"page": "\n",
    b"row": "\n",
    b"tab": "\t",
    b"cell": "\t",
}


#: characters RTF names by a control word
_CHARS = {
    b"endash": "–",
    b"emdash": "—",
    b"lquote": "‘",
    b"rquote": "’",
    b"ldblquote": "“",
    b"rdblquote": "”",
    b"bullet": "•",
    b"emspace": " ",
    b"enspace": " ",
    b"qmspace": " ",
}
#: \fcharsetN → code page (the charsets a Bulgarian bill's fonts have)
_CHARSETS = {0: "cp1252", 204: "cp1251", 238: "cp1250", 161: "cp1253", 162: "cp1254", 186: "cp1257"}
_FONT_RE = re.compile(rb"\{\\f(\d+)(?:\\[a-z]+-?\d* ?)*?\\fcharset(\d+)")


def _letters(s: str) -> int:
    return sum(1 for c in s if "а" <= c.lower() <= "я")


def rtf_text(raw: bytes) -> str:
    """The document's text. Bytes are read in the code page of their font; should that lose
    Cyrillic letters against reading every byte in the document's code page (a file whose
    font table does not say what its bytes are), the document's code page is used."""
    by_font = _rtf_text(raw, fonts=True)
    plain = _rtf_text(raw, fonts=False)
    return by_font if _letters(by_font) >= _letters(plain) else plain


def _rtf_text(raw: bytes, *, fonts: bool) -> str:
    m = re.search(rb"\\ansicpg(\d+)", raw[:4096])
    codepage = f"cp{int(m.group(1))}" if m else "cp1251"
    pages: dict[int, str] = {}
    if fonts:
        for f in _FONT_RE.finditer(raw):
            if (cp := _CHARSETS.get(int(f.group(2)))) is not None:
                pages[int(f.group(1))] = cp
    d = re.search(rb"\\deff(\d+)", raw[:4096])
    default = int(d.group(1)) if d else -1
    font = default
    out: list[str] = []
    stack: list[tuple[bool, int, int]] = []
    skip, uc, pending = False, 1, 0
    star = False
    for t in _TOKEN.finditer(raw):
        word, num, hexb, sym, brace, text = t.groups()
        if brace == b"{":
            stack.append((skip, uc, font))
            star = False
            continue
        if brace == b"}":
            skip, uc, font = stack.pop() if stack else (False, 1, default)
            continue
        if sym is not None:
            if sym == b"*":
                star = True
                skip = True
            elif not skip and sym in (b"\\", b"{", b"}"):
                out.append(sym.decode())
            elif not skip and sym == b"~":
                out.append("\u00a0")
            elif not skip and sym in (b"-", b"_"):
                out.append("-" if sym == b"_" else "")
            continue
        if word is not None:
            if word in _SKIP:
                skip = True
            elif word == b"uc" and num is not None:
                uc = int(num)
            elif word == b"u" and num is not None:
                if not skip:
                    n = int(num)
                    out.append(chr(n + 65536 if n < 0 else n))
                pending = uc
            elif not skip and word in _BREAK:
                out.append(_BREAK[word])
            elif not skip and word in _CHARS:
                out.append(_CHARS[word])
            elif not skip and word == b"f" and num is not None:
                font = int(num)
            elif not skip and word == b"plain":
                font = default
            star = False
            continue
        if hexb is not None:
            if pending:
                pending -= 1
            elif not skip:
                out.append(
                    bytes([int(hexb, 16)]).decode(pages.get(font, codepage), errors="replace")
                )
            continue
        if text is not None and not skip:
            s = text.decode(pages.get(font, codepage), errors="replace")
            if pending:
                drop = min(pending, len(s))
                s, pending = s[drop:], pending - drop
            out.append(s)
    del star
    return re.sub(r"[ \t]*\n[ \t]*", "\n", "".join(out))
