# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Citations of an act that was repealed as a whole (``act-repealed``, „За проверка“).

„… се обжалва и изпълнява по реда на Закона за административното производство“ (ППЗНЗ чл. 41,
ал. 5) long after АПК repealed that law (ДВ бр. 30/2006). The repealed act has no text in the
corpus; its repeal has: the provision of a law we hold that says „Този закон отменя Закона за
… (обн., ДВ, бр. … от … г.)“. :func:`repeals` reads those provisions, :func:`citations` finds
the texts in force that still name such an act. A name alone proves little, so a text counts
only when

* its words were written before the ДВ issue that repealed the act, and have stood unchanged;
* it is not a transitional or final provision, nor an instruction amending another act;
* it does not say it speaks of a repealed act („отменения Закон за …“, „до отмяната му“);
* it does not tell of deals and takings of the past („приватизирани по реда на …“);
* the name is not the beginning of a longer title in force („Закона за акцизите и данъчните
  складове“), nor a part of another title.

The kernel does not judge these findings: the cited act is no act of the corpus. They are
signals, and stay so without a review (METHODOLOGY §4)."""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from typing import Any

from murtvi.model import Unit, Version

_TRANSITIONAL = ("pzr", "pr", "zr")
_WORD_RE = re.compile(r"\w+")
#: „Закона за банките (обн., ДВ, бр. 52 от 1997 г.“, „Законът за …  (обн.“
_NAMED_RE = re.compile(
    r"(?P<kind>[Зз]акон|[Кк]одекс)(?:а|ът)\s+(?P<name>(?:за|на|срещу|против)\s"
    # „Законът за изпълнение на Регламент на Съвета (ЕО) № 1236/2005 …“ (ДВ бр. 82/2020, § 3)
    r"(?:[^()„“;:]|\((?:ЕО|ЕС|ЕИО)[^()]{0,12}\)){4,400}?)\s*"
    r"\(\s*(?:обн\.?,?\s*)?ДВ,?\s*бр\.\s*(?P<n>\d+)\s+от\s+(?P<y>\d{4})\s*г"
)
#: the provision repeals whole acts and nothing else: not „чл. 5 от Закона за … се отменя“
_REPEALS_RE = re.compile(
    r"^(?:(?:Този|Настоящият)\s+(?:закон|кодекс)\s+отменя\s+|Кодексът\s+отменя\s+|"
    r"Отменя(?:т)?\s+се\s*:?\s*)(?=Закон|Кодекс|закон)"
)
_IS_REPEALED_RE = re.compile(
    r"^(?:Закон|Кодекс)ът\s(?:[^()]|\((?:ЕО|ЕС|ЕИО)[^()]{0,12}\))*\([^()]*\)\s*се\s+отменя(?:т)?\b"
)
_LIST_HEAD_RE = re.compile(
    r"(?:отменя(?:т)?\s+се|(?:закон|кодекс)(?:ът)?\s+отменя)\s*:\s*$", re.IGNORECASE
)
#: the text knows the act is gone, or quotes its promulgation to tell it from another
_SAYS_REPEALED_RE = re.compile(r"отменен|отмяна|отменя|досегашн|дотогава|предишн|бившия", re.I)
_CITES_ISSUE_RE = re.compile(r"\s*\((?:обн|ДВ|отм)", re.I)
_AMENDS_RE = re.compile(r"\bдумите\b|\bнавсякъде\b|§\s*\d+[а-я]?\.\s+В\s*$", re.I)
#: things done under the act while it was in force
_PAST_RE = re.compile(
    r"приватизиран|построен|изграден|закупил|купувач|закупен|отчужден|отчуждител|разсрочен|"
    r"придобит|обезщетен|картотекиран|изселил|преобразуван|\bпрез\s+периода\b",
    re.I,
)
#: the name goes on: „… Закона за банките и …“ is longer only if a title in force says so, but
#: „Закона за контрол на …“ after a shorter name always is
_GOES_ON_RE = re.compile(r"\s*,?\s*(?:и\s+за|за|срещу|сред|при)\s", re.I)
_RULES_OF_RE = re.compile(r"(?:[Пп]равилник\w*|[Нн]аредб\w*)\s+за\s+прилагане(?:то)?\s+на\s*$")


@dataclass(frozen=True)
class Repeal:
    """An act repealed whole, and the provision of the corpus that repealed it."""

    title: str  # „Закон за банките“
    name: tuple[str, ...]  # the words after „Закон“
    kind: str  # „закон“ or „кодекс“
    promulgated: tuple[int, int]  # issue, year
    #: the day of the ДВ issue that carried the repeal
    issued: str
    #: the day the repeal took effect; ``None`` when the repealing act is built from a seed
    #: that starts later
    day: str | None
    act: str | None = None  # the act of the corpus that repealed it, and its provision
    unit: Unit | None = None
    #: a repeal no act of the corpus holds (data/bulk/repealed-acts.yaml)
    recorded: dict[str, Any] | None = None


@dataclass(frozen=True)
class Citation:
    unit: Unit
    version: Version
    repeal: Repeal
    start: int
    end: int


def title_words(names: Iterable[str]) -> set[tuple[str, ...]]:
    """Titles as words, without their first („Закон“)."""
    return {w[1:] for t in names if len(w := _words(t)) > 1}


def _words(text: str) -> tuple[str, ...]:
    return tuple(w.lower() for w in _WORD_RE.findall(text))


def _at(u: Unit, day: str) -> Version | None:
    return next(
        (v for v in u.versions if v.span.from_ <= day and (v.span.to is None or day < v.span.to)),
        None,
    )


def _live_text(u: Unit, day: str) -> tuple[Version, str] | None:
    v = _at(u, day)
    return (v, v.text) if v is not None and v.status == "live" and v.text else None


def repeals(
    acts: Iterable[tuple[str, str | None, list[Unit]]],
    names: Iterable[str],
    as_of: str,
    recorded: Iterable[dict[str, Any]] = (),
) -> list[Repeal]:
    """Every act a provision in force on ``as_of`` repealed whole. ``acts``: (slug, day of
    promulgation, units). ``names``: the titles the acts of the corpus bear or bore; an act
    under one of them is left out, for the law now in force took its name (Закон за независимия
    финансов одит of 2001 and of 2016) and a citation of it may well be of that law.
    ``recorded``: the entries of ``data/bulk/repealed-acts.yaml``."""
    titles = title_words(names)
    out: dict[tuple[str, ...], Repeal] = {}
    for x in recorded:
        name = _words(x["title"])[1:]
        by = x["repealedBy"]
        if name in titles or by["inForce"] > as_of:
            continue
        out[name] = Repeal(
            title=x["title"],
            name=name,
            kind=_words(x["title"])[0],
            promulgated=(int(x["promulgated"]["number"]), int(x["promulgated"]["year"])),
            issued=by["date"],
            day=by["inForce"],
            recorded=x,
        )
    for slug, promulgated, units in acts:
        by_slug = {u.slug: u for u in units}
        for u in units:
            if u.slug.split("/")[0] not in (*_TRANSITIONAL, "dr"):
                continue
            got = _live_text(u, as_of)
            if got is None:
                continue
            v, text = got
            head = by_slug.get(u.parent or "")
            above = _live_text(head, as_of) if head is not None else None
            listed = above is not None and _LIST_HEAD_RE.search(above[1]) is not None
            if not (
                _REPEALS_RE.match(text)
                or _IS_REPEALED_RE.match(text)
                or (listed and re.match(r"[Зз]акон|[Кк]одекс", text))
            ):
                continue
            issued = v.cause.dv.date if v.cause.dv is not None else promulgated
            seeded = v.cause.type == "seed"
            if seeded:
                issued = promulgated
            if issued is None:
                continue
            for m in _NAMED_RE.finditer(text):
                name = _words(m["name"])
                if name in titles or name in out:
                    continue
                kind = m["kind"].lower()
                out[name] = Repeal(
                    title=f"{kind.capitalize()} {re.sub(r'\s+', ' ', m['name']).strip()}",
                    name=name,
                    kind=kind,
                    promulgated=(int(m["n"]), int(m["y"])),
                    issued=issued,
                    day=None if seeded else v.span.from_,
                    act=slug,
                    unit=u,
                )
    return list(out.values())


def citations(
    units: list[Unit],
    known: list[Repeal],
    titles: set[tuple[str, ...]],
    as_of: str,
    written: Callable[[Unit, str], str | None],
) -> list[Citation]:
    """The texts of an act in force on ``as_of`` that name an act of ``known`` as if it were
    in force. ``titles``: :func:`title_words` of the corpus; ``written``: the day the quoted
    words of a unit were enacted, ``None`` when unknown (then nothing is said)."""
    out: list[Citation] = []
    if not known:
        return out
    by_name = {r.name: r for r in known}
    rx = re.compile(
        r"\b(?:закон|кодекс)(?:а|ът)?\s+("
        + "|".join(
            r"\W+".join(map(re.escape, r.name)) for r in sorted(known, key=lambda r: -len(r.name))
        )
        + r")(?!\w)",
        re.I,
    )
    for u in units:
        if u.slug.split("/")[0] in _TRANSITIONAL:
            continue
        got = _live_text(u, as_of)
        if got is None:
            continue
        v, text = got
        seen: set[tuple[str, ...]] = set()
        for m in rx.finditer(text):
            name = _words(m[1])
            before, after = text[: m.start()], text[m.end() :]
            if name in seen or _longer(name, before, after, titles):
                continue
            near = before[-160:]
            if (
                _SAYS_REPEALED_RE.search(near)
                or _CITES_ISSUE_RE.match(after)
                or _AMENDS_RE.search(near)
                or _PAST_RE.search(before[-240:])
                or _PAST_RE.search(after[:80])
                or _RULES_OF_RE.search(before)
            ):
                continue
            r = by_name[name]
            said = written(u, text[max(0, m.start() - 25) : m.end()])
            if said is None or said >= r.issued:
                continue
            seen.add(name)
            out.append(Citation(u, v, r, m.start(), m.end()))
    return out


def _longer(name: tuple[str, ...], before: str, after: str, titles: set[tuple[str, ...]]) -> bool:
    """The name is the beginning of a longer title, or stands inside another one."""
    if _GOES_ON_RE.match(after):
        return True
    nxt = _words(after[:60])[:1]
    lead = _words(before[-200:])
    for t in titles:
        if len(t) > len(name) and t[: len(name)] == name and t[len(name) : len(name) + 1] == nxt:
            return True
        # „Закона за възстановяване собствеността върху някои отчуждени имоти по Закона за
        # териториално и селищно устройство, …“
        for i in range(1, len(t) - len(name)):
            if t[i + 1 : i + 1 + len(name)] == name and t[i] in ("закона", "кодекса"):
                k = min(3, i)
                if lead[-k:] == t[i - k : i]:
                    return True
    return False


__all__ = ["Citation", "Repeal", "citations", "repeals", "title_words"]
