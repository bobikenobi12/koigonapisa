# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""EU acts as Bulgarian texts cite them → kind, year, number and CELEX (docs/EU.md).

„Регламент (ЕС) 2016/679“, „Директива 95/46/ЕО“, „Регламент (ЕО) № 1/2003“, „Регламент (ЕИО)
№ 2137/85“, „Решение № 1673/2006/ЕО“, and lists under one noun („директиви 97/7/ЕО, 98/27/ЕО и
2002/65/ЕО“).

Which number is the year follows the EU's own numbering: a directive, and a decision written
„2005/909/ЕО“, is year/number; a regulation until 2014 is „№ number/year“; from 2015 every act
is „(ЕС) year/number“; years before 1999 have two digits. When both numbers can be a year and
both readings fit the numbering of their time („Решение № 87/95/ЕИО“ is Decision 87/95/EEC),
the form decides and the other reading is kept in ``alt``: the table of acts settles it.

The site has its own reader for documents (apps/web/lib/legal/eu-cite.ts). The two are not
merged; both pass data/citation-cases/eu.json.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

_E = "[ЕE]"
_DOMAIN = f"(?:{_E}ИО|{_E}[СC]|{_E}[ОO]|{_E}вратом|{_E}ВРАТОМ|{_E}ОВС|ПВР|ОВППС)"
_DOMAINS = rf"\(\s*{_DOMAIN}(?:\s*,\s*{_DOMAIN})*\s*\)"
#: CELEX type, the noun in the singular, its forms
_NOUNS: tuple[tuple[str, str, str], ...] = (
    ("F", "Рамково решение", r"рамков(?:о(?:то)?|и(?:те)?)\s+решени(?:е(?:то)?|я(?:та)?)"),
    ("R", "Регламент", r"регламент(?:а|ът|и(?:те)?)?"),
    ("L", "Директива", r"директив(?:а(?:та)?|и(?:те)?)"),
    ("D", "Решение", r"решени(?:е(?:то)?|я(?:та)?)"),
)
_AFTER_NOUN = (
    r"(?:\s+за\s+изпълнение|\s+делегиран[аои]?)?"
    r"(?:\s+на\s+(?:Комисията|Съвета|Европейския\s+парламент\s+и\s+на\s+Съвета))?"
)
_HEAD = re.compile(
    r"(?<![^\W_])(?:" + "|".join(f"({n[2]})" for n in _NOUNS) + r")(?![^\W\d_])"
    rf"{_AFTER_NOUN}\s+(?=[(№\d])",
    re.IGNORECASE,
)
_ITEM = re.compile(
    rf"({_DOMAINS}\s*)?(№\s*)?(\d{{1,4}})/(\d{{1,4}})(?:/({_DOMAIN}))?(?![^\W_]|/\d)"
)
_NEXT = re.compile(r"\s*,\s*(?:и\s+)?|\s+и(?:ли)?\s+")


@dataclass(frozen=True)
class EuCitation:
    kind: str
    year: int
    number: int
    #: sector 3, year, type, number in four digits: „32016R0679“
    celex: str
    #: the act as written, under its own noun
    label: str
    start: int
    end: int
    #: the other reading, when both numbers could be the year
    alt: str | None = None


def celex_of(kind: str, year: int, number: int) -> str:
    return f"3{year}{kind}{number:04d}"


def _year(text: str) -> int | None:
    n = int(text)
    if len(text) == 4:
        return n if 1952 <= n <= 2099 else None
    if len(text) == 2:  # 1958–1998; from 1999 the year is written in full
        return 1900 + n if 58 <= n <= 99 else None
    return None


def _read(kind: str, m: re.Match[str]) -> tuple[int, int, str | None] | None:
    prefix, sign, a, b, suffix = m.groups()
    # „Решение № 5/2010“ is a Bulgarian decision unless it says whose it is
    if kind in "DF" and not prefix and not suffix:
        return None
    # a bare „Регламент 1/2003“ needs its „№“; a bare „Директива 2006/112“ needs a full year
    if not prefix and not suffix and not (sign if kind == "R" else len(a) == 4):
        return None
    first, second = _year(a), _year(b)
    # (year, number, fits the numbering of its time)
    year_first = (first, int(b), kind != "R" or first >= 2015) if first and int(b) > 0 else None
    number_first = (
        (second, int(a), second <= 2014) if kind != "L" and second and int(a) > 0 else None
    )
    by_form = [
        r
        for r in (
            (year_first, number_first) if kind == "L" or not sign else (number_first, year_first)
        )
        if r is not None
    ]
    if not by_form:
        return None
    main = next((r for r in by_form if r[2]), by_form[0])
    other = next((r for r in by_form if r is not main and r[2] and main[2]), None)
    alt = celex_of(kind, other[0], other[1]) if other else None
    return main[0], main[1], alt if alt != celex_of(kind, main[0], main[1]) else None


def _tidy(text: str) -> str:
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"\(\s+", "(", text)
    text = re.sub(r"\s+\)", ")", text)
    return re.sub(r"№\s*", "№ ", text).strip()


def find_eu_citations(text: str) -> list[EuCitation]:
    """Every EU act cited in ``text``, in order; a list under one noun gives one per act."""
    out: list[EuCitation] = []
    pos = 0
    while head := _HEAD.search(text, pos):
        kind, one, _ = _NOUNS[next(i for i, g in enumerate(head.groups()) if g is not None)]
        at = done = head.end()
        first = True
        while m := _ITEM.match(text, at):
            # after the first, an item must say whose act it is: „… и 5/2010“ is not one
            if not first and not m.group(1) and not m.group(5):
                break
            read = _read(kind, m)
            if read:
                year, number, alt = read
                out.append(
                    EuCitation(
                        kind=kind,
                        year=year,
                        number=number,
                        celex=celex_of(kind, year, number),
                        label=f"{one} {_tidy(m.group(0))}",
                        start=m.start(),
                        end=m.end(),
                        alt=alt,
                    )
                )
            elif first:
                break
            first = False
            at = done = m.end()
            sep = _NEXT.match(text, at)
            if not sep:
                break
            at = sep.end()
        pos = max(head.end(), done)
    return out


__all__ = ["EuCitation", "celex_of", "find_eu_citations"]
