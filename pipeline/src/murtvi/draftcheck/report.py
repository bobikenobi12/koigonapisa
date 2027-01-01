# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The draft check's answer as one JSON document with a fixed shape (``draft-check/1``).

The engine speaks in its own terms („text not found: „…“ in chl-5/al-2“). A drafter gets a
code, which a client may rely on, and a plain Bulgarian sentence; the engine's own words stay
beside them (``engine``) for whoever wants to see what the machine said. A reason or a note
with no entry here is not hidden: it gets the code ``other`` and the engine's words.

The document never says the draft is right. :data:`SCOPE` is the one sentence about what was
checked, and it goes out with every answer.
"""

from __future__ import annotations

import re
from typing import Any

from murtvi.draftcheck.check import Result
from murtvi.draftcheck.state import StateNotes

SCHEMA = "draft-check/1"

#: what the check is, said once, with every answer
SCOPE = (
    "Проверено е само дали всяка разпоредба на проекта може да се изпълни върху текста "
    "към {day} и какво стои на посоченото място. Не е проверено дали проектът е правилен, "
    "целесъобразен или съобразен с Конституцията и с правото на Европейския съюз."
)

STATES = {
    "applied": "прилага се",
    "applied-note": "прилага се с бележка",
    "not-applied": "не се прилага",
    "not-checked": "не е проверено",
    "not-read": "не е прочетена",
}

#: why a failed instruction was not checked (the keys of ``check.UNCHECKED``)
UNCHECKED_BG = {
    "heading": "Разпоредбата изменя заглавие, а заглавията към минал ден не са налични при нас.",
    "euro": "Разпоредбата цитира сума в левове, а при нас сумите са показани в евро.",
    "pending-unit": "Посочената разпоредба е обнародвана, но още не е в сила към този ден.",
    "follows-unapplied": "Разпоредбата стъпва на предходна от същия параграф, която не е "
    "изпълнена, и не може да се провери отделно.",
}

#: the engine's reason → (code, Bulgarian); the first that matches
REASONS: list[tuple[re.Pattern[str], str, str]] = [
    (re.compile(p), code, bg)
    for p, code, bg in [
        (r"^text not found", "words-not-found",
         "Цитираните думи не са намерени на посоченото място."),
        (r"^sentence .* not found|has \d+ sentences", "sentence-not-found",
         "Посоченото изречение не е намерено в разпоредбата."),
        (r"^parent \S+ does not exist", "parent-missing",
         "Разпоредбата, в която се създава новият текст, не съществува към този ден."),
        (r"does not exist", "unit-missing",
         "Посочената разпоредба не съществува към този ден."),
        (r"is (?:already )?repealed", "unit-repealed", "Посочената разпоредба вече е отменена."),
        (r"already exists|is occupied|numbering clash", "number-taken",
         "Разпоредба с този номер вече съществува."),
        (r"is not the unit quoted|new text is for", "wrong-unit",
         "Новият текст е за друга разпоредба, а не за посочената."),
        (r"^new text has no designator|^no new text", "new-text-unclear",
         "Новият текст липсва или не започва с номера на разпоредбата."),
        (r"^cannot pair", "numbers-unpaired",
         "Броят на старите номера не съвпада с броя на новите."),
        (r"found \d+×|\d+ occurrences", "words-ambiguous",
         "Цитираните думи се срещат повече от веднъж и не е ясно кои са."),
    ]
]  # fmt: skip

#: the engine's note on an instruction it carried out → (code, Bulgarian)
NOTES: list[tuple[re.Pattern[str], str, str]] = [
    (re.compile(p), code, bg)
    for p, code, bg in [
        (r"read as .* \((?:another word ending|case otherwise|opens a sentence)\)",
         "other-form", "Думите са намерени само в друга форма (окончание или главна буква)."),
        (r"read as .* \((?:spaced otherwise|the text's own spacing|a dash|a comma the text lacks"
         r"|the comma before them|the thousands set apart)\)", "other-punctuation",
         "Думите са намерени само с друга пунктуация или разредка."),
        (r"read as .* \(elided|read as .* \(no алинеи\)", "unit-elided",
         "Посочена е разпоредба без алинея или точка; приета е единствената възможна."),
        (r"read without the mark", "without-mark",
         "Думите са намерени само без препинателния знак в цитата."),
        (r"\d+ occurrences of .*; all changed", "all-occurrences",
         "Думите се срещат повече от веднъж; заменени са всички."),
        (r"\d+ occurrences of .*; the (?:first|one after)", "one-occurrence",
         "Думите се срещат повече от веднъж; заменено е само едно място."),
        (r"not in sentence \S+; found once", "other-sentence",
         "Думите не са в посоченото изречение, а в друго на същата разпоредба."),
        (r"left unchanged|kept$", "partly-unchanged",
         "На едно от местата думите са оставени без промяна (част са от друго име или цитат)."),
        (r"created, but .* does not exist|of a unit that does not exist yet", "parent-created",
         "Създадена е разпоредба в състава на друга, която не съществува към този ден."),
        (r"numbering clash", "number-shared",
         "Номерът вече е даден на друга разпоредба от скорошен закон."),
        (r"no occurrence in the act, nothing changed", "nothing-changed",
         "Думите не се срещат никъде в акта; нищо не е променено."),
        (r"the act's title changed", "title", "Променя се наименованието на акта."),
    ]
]  # fmt: skip


_DASHES = "-–—‑−"
_QUOTES = "„“”\"«»"


def standing_otherwise(old: str | None, found: str | None) -> str | None:
    """The words at the place that are ``old`` but for a dash, a space or a quotation mark
    („т. 1-3“ quoted, „т. 1 – 3“ in the text); None when there are none."""
    if not old or not found:
        return None
    parts: list[str] = []
    for c in " ".join(old.split()):
        if c in _DASHES:
            parts.append(rf"\s*[{re.escape(_DASHES)}]\s*")
        elif c == " ":
            parts.append(r"\s*")
        elif c in _QUOTES:
            parts.append(f"[{re.escape(_QUOTES)}]")
        else:
            parts.append(re.escape(c))
    m = re.search("".join(parts), found)
    return m.group(0) if m and m.group(0) != old else None


def _match(table: list[tuple[re.Pattern[str], str, str]], words: str) -> dict[str, str]:
    for rx, code, bg in table:
        if rx.search(words):
            return {"code": code, "text": bg, "engine": words}
    return {"code": "other", "text": "Виж бележката на машината.", "engine": words}


def instruction(res: Result) -> dict[str, Any]:
    """One instruction's line of the report."""
    state = res.state
    out: dict[str, Any] = {
        "section": res.section,
        "unit": res.unit,
        "kind": res.kind,
        "targets": [
            {"slug": s, "label": t} for s, t in zip(res.target_slugs, res.targets, strict=True)
        ],
        "state": state,
        "stateText": STATES[state],
        "instruction": res.raw,
    }
    if state == "not-applied":
        out["reason"] = _match(REASONS, res.reason or "")
        near = standing_otherwise(res.old, res.found)
        if out["reason"]["code"] == "words-not-found" and near:
            out["reason"] = {
                "code": "words-differ-in-marks",
                "text": "Цитираните думи стоят на мястото с друго тире, интервал или кавички: "
                f"„{near}“.",
                "engine": res.reason,
            }
    elif state == "not-checked":
        out["reason"] = {
            "code": f"not-checked-{res.unchecked}",
            "text": UNCHECKED_BG[str(res.unchecked)],
            **({"engine": res.reason} if res.reason else {}),
        }
    elif state == "not-read":
        out["reason"] = {
            "code": "not-read",
            "text": "Разпоредбата не е прочетена от машината. Не е проверена.",
            **({"engine": res.reason} if res.reason else {}),
        }
    if res.notes and state in ("applied", "applied-note"):
        out["notes"] = [_match(NOTES, w) for w in res.notes]
    if res.old:
        out["lookedFor"] = res.old
    if res.new:
        out["puts"] = res.new
    if res.found is not None and state == "not-applied":
        out["found"] = res.found
    return out


def _article(slug: str) -> str:
    """„chl-5/al-2“ → „chl-5“; „dr/par-1/t-3“ → „dr/par-1“."""
    parts = slug.split("/")
    return "/".join(parts[: 2 if parts[0] in ("dr", "pzr", "pr", "zr") else 1])


def refusal(code: str, text: str, **more: Any) -> dict[str, Any]:
    """An answer that checks nothing, and says so."""
    return {"schema": SCHEMA, "refused": {"code": code, "text": text}, **more}


def report(
    results: list[Result],
    *,
    act: str,
    title: str,
    day: str,
    data_day: str,
    notes: StateNotes,
    sections: int,
    citations: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """The whole answer. ``sections``: the §§ found in the draft, read or not, so that a reader
    sees how much of the draft the answer covers."""
    lines = [instruction(r) for r in results]
    if not lines:
        return refusal(
            "nothing-read",
            "От проекта не е прочетена нито една разпоредба, която изменя този акт. "
            "Нищо не е проверено.",
            act=act,
            asOf=day,
        )
    counts = {s: sum(1 for x in lines if x["state"] == s) for s in STATES}
    # units promulgated and not yet in force in the articles (or §§) the draft changes
    touched = {_article(t["slug"]) for x in lines for t in x["targets"]}
    pending = [
        {"slug": s, "inForceFrom": d}
        for s, d in sorted(notes.pending.items())
        if _article(s) in touched
    ]
    return {
        "schema": SCHEMA,
        "act": act,
        "title": title,
        "asOf": day,
        "dataDay": data_day,
        "scope": SCOPE.format(day=f"{day[8:10]}.{day[5:7]}.{day[:4]} г."),
        "sections": sections,
        "counts": {"instructions": len(lines), **counts},
        "instructions": lines,
        # promulgated changes to the same units that are not yet in force on the day: the
        # draft was read against a text that is about to change there
        "pending": pending,
        # citations in the texts the draft writes that name a unit not in force once the
        # draft is carried out. Read by the extractor the site's findings rest on, but not
        # measured on bills yet (docs/DRAFT-CHECK.md): a list to look at, not a verdict
        "citations": citations or [],
    }
