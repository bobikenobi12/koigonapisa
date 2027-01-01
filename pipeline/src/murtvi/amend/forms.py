# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The same words in another form: „Навсякъде в закона думите „Министърът на земеделието“ …“
where the act also has „министърът на земеделието“ in the middle of a sentence.

ДВ lists the forms of a name („министърът на Х“, „министъра на Х“) that its drafters
remembered; the act may have one more. A form counts as the same words only when nothing but
the letters' case or the ending of the first word differs, and that first word stands in the new
words too, so the new words take the same form without a guess. Everything else (a plural for a
singular, an article on an adjective the new words do not have) is left and only reported."""

from __future__ import annotations

import re

_QUOTED_RE = re.compile(r"„([^„“]*)“")


def quoted(raw: str) -> list[str]:
    """Every phrase the instruction puts in quotes, inner quotes and quotes ДВ left open too."""
    out = [m.group(1) for m in _QUOTED_RE.finditer(raw)]
    for m in re.finditer("„", raw):
        depth = 0
        for k in range(m.start(), len(raw)):
            depth += (raw[k] == "„") - (raw[k] == "“")
            if depth == 0:
                out.append(raw[m.start() + 1 : k])
                break
        end = raw.find("“", m.start())
        if end > 0:
            out.append(raw[m.start() + 1 : end])
    return list(dict.fromkeys(x.strip() for x in out if x.strip()))


def _endings(word: str) -> set[str]:
    """The word (in lower case) and what differs from it by the article alone."""
    w = word.lower()
    out = {w}
    if len(w) < 5 or not re.fullmatch(r"[а-я]+", w):
        return out
    if re.search(r"(?:ият|ия)$", w):
        # „регистрираният“, „регистрирания“, „регистриран“; „агенция“, „агенцията“
        stem = re.sub(r"(?:ият|ия)$", "", w)
        out |= {stem + "ият", stem + "ия", stem}
        if w.endswith("ия"):
            out.add(w + "та")
    elif re.search(r"(?:ът|ят)$", w):
        out |= {w[:-2], w[:-2] + ("а" if w.endswith("ът") else "я")}
    elif re.search(r"(?:ата|ята|ото|ето|ите)$", w):
        out.add(w[:-2])
    elif w[-1] in "ая":
        out |= {w + "та", w[:-1], w[:-1] + ("ът" if w.endswith("а") else "ят")}
    elif w[-1] in "ое":
        out.add(w + "то")
    elif w[-1] == "и":
        out.add(w + "те")
    else:
        out |= {w + "а", w + "ът", w + "я", w + "ят", w + "ия", w + "ият"}
    return out


def _as_spelled(new: str, old: str, got: str) -> str:
    """``new`` with the capitals ``got`` has where the quoted ``old`` has none, and back."""
    if got.isupper() and not old.isupper():
        return new.upper()
    if got[:1].isupper() and old[:1].islower():
        return new[:1].upper() + new[1:]
    if got[:1].islower() and old[:1].isupper() and new[1:2].islower():
        return new[:1].lower() + new[1:]
    return new


def same_words(text: str, old: str, new: str) -> dict[str, str]:
    """What ``text`` has for ``old`` in another case or with another article on its first word
    -> what stands for it after the change. Nothing for a single word."""
    words = old.split()
    if len(words) < 2 or not words[0].isalpha() or not new.split():
        return {}
    head, rest = words[0], words[1:]
    first = new.split(maxsplit=1)[0]
    heads = {head.lower()}
    if first.lower() in _endings(head):
        heads |= _endings(head)
    rx = re.compile(
        r"(?<![\w-])(?P<h>"
        + "|".join(re.escape(h) for h in sorted(heads, key=len, reverse=True))
        + r")(?P<r>\s+"
        + r"\s+".join(re.escape(w) for w in rest)
        + r")(?!\w)",
        re.I,
    )
    out: dict[str, str] = {}
    for m in rx.finditer(text):
        got = m.group(0)
        if got == old:
            continue
        put = new
        if m.group("h").lower() != head.lower():
            put = m.group("h").lower() + new[len(first) :]
            if old[:1].isupper():
                put = put[:1].upper() + put[1:]
        out[got] = _as_spelled(put, old, got)
    return out


_STEM_RE = re.compile(
    r"(?:ския|ският|ската|ското|ските|ска|ско|ски|ията|ият|овете|ове|ите|ата|ята|ът|ят|та|то|те|"
    r"ия|а|я|и|о|е)$"
)


def alike(text: str, old: str) -> list[re.Match[str]]:
    """Every place where ``text`` has the words of ``old``, also with other endings or capitals;
    a single word only as it is, in any case."""
    parts = []
    words = old.split()
    for w in words:
        m = re.fullmatch(r"([а-яА-Я]{5,})([,;“]*)", w)
        stem = _STEM_RE.sub("", m.group(1)) if m and len(words) > 1 else ""
        parts.append(
            re.escape(stem) + r"[а-я]{0,5}" + re.escape(m.group(2))
            if m and len(stem) > 3
            else re.escape(w)
        )
    if not parts:
        return []
    return list(re.finditer(r"(?<!\w)" + r"\s+".join(parts) + r"(?!\w)", text, re.I))


def left_standing(text: str, old: str, new: str, raw: str = "") -> str | None:
    """The first words of ``text`` that a replacement of ``old`` by ``new`` everywhere should have
    reached and did not: not the new words themselves, nor a form the instruction names apart."""
    named = {x for x in quoted(raw) if x != old}
    more = new[len(old) :] if new.lower().startswith(old.lower()) else ""
    for m in alike(text, old):
        there = more and text[m.end() :].startswith(more)
        if not there and m.group(0) not in named and m.group(0) != new:
            return m.group(0)
    return None


def capitals_standing(text: str, old: str, new: str, raw: str = "") -> str | None:
    """The words of ``old``, quoted in small letters, that ``text`` still has all in capitals, as
    the forms and their titles print them. Not an abbreviation or a word of under four letters,
    nor words the instruction names so itself."""
    if old.isupper() or sum(c.isalpha() for c in old) < 4:
        return None
    named = {*quoted(raw), new}
    more = new[len(old) :].lower() if new.lower().startswith(old.lower()) else ""
    for m in alike(text, old):
        there = more and text[m.end() :].lower().startswith(more)
        if m.group(0).isupper() and not there and m.group(0) not in named:
            return m.group(0)
    return None
