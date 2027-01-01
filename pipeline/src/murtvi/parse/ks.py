# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Constitutional Court rulings as published in ДВ: which units of an act they void.

A ruling's operative part follows "РЕШИ:" and ends before the signatures or a
dissenting opinion. Only its "Обявява за противоконституцион…" sentences change the
law. One sentence can name several acts, each list of provisions followed by the
act it belongs to::

    Обявява за противоконституционни разпоредбите на чл. 19, чл. 20 … от Закона за
    медиацията (обн., …) и на чл. 78а, чл. 140а … от Гражданския процесуален кодекс
    (обн., …).

The provisions listed before *our* act's name are voided (Конституция чл. 151,
ал. 2: from three days after the ruling's promulgation, the ЗНА default the engine
already applies). A provision voided only in part ("в частта …", "думите …",
"изречение второ") is not a whole unit. When the ruling quotes the voided words of a
single provision ("чл. 189з … в частта „28 и“"), they are struck (``delete-words``,
note ``ks-voided-words``) and the rest of the provision stays in force; anything else
(a sentence, a part described in prose, several provisions sharing one quote) is
reported as ``unparsed`` and never applied silently. The qualifier may come before the
act's name or after it ("чл. 240а, ал. 7 от Наказателния кодекс (обн. …) в частта …").
Rulings that reject a petition ("Отхвърля искането …") change nothing.

A ruling of the Supreme Administrative Court that annuls provisions of a regulation
("Отменя разпоредбата на чл. 87а … от Правилника …") is read the same way. It takes
effect when the ruling becomes final (АПК чл. 194), before ДВ publishes it; the export dates
it on the day of publication, the latest such day ДВ gives.
"""

from __future__ import annotations

import re
from dataclasses import replace
from typing import Any

from murtvi.amend.engine import is_prefix
from murtvi.legal.alphabet import BG_ALPHABET
from murtvi.legal.paths import parse_heading
from murtvi.parse.amending import AmendOp, _citations, _expand
from murtvi.parse.normalize import normalize_inline

_OPERATIVE_RE = re.compile(
    # „Р Е Ш И :“ as ДВ sets it letter-spaced (бр. 8/1999)
    r"\bР\s?Е\s?Ш\s?И\s*:(?P<body>.*?)(?=Решението\s+е\s+подписано|Председател\s*:|ОСОБЕНО\s+МНЕНИЕ|$)",
    re.S,
)
_VOIDS_RE = re.compile(
    # „Установява противоконституционност на чл. 75, т. 5 и 6 от Закона за българските
    # лични документи …“ (КС Решение № 2/2011, ДВ бр. 32/2011): the older formula
    # „Обявява противоконституционността на чл. 7, ал. 3 …“ (ДВ бр. 97/2009, ЗУПГМЖСВ)
    r"(?:Обявява\s+за\s+противоконституцион\w*|"
    r"Обявява\s+противоконституционност\w*\s+на|Установява\s+противоконституционност\w*\s+на|"
    # „Отменя като незаконосъобразна разпоредбата на § 4, ал. 2 …“ (ВАС, ДВ бр. 73/2001)
    # „Отменя частично нормата на чл. 295, ал. 6 …“ (ВАС, ДВ бр. 43/2012)
    r"Отменя(?:\s+като\s+незаконосъобразн\w+|\s+частично)?(?=\s+(?:разпоредб|норма|текст|чл\.|§)))\s+"
    # „Отклонява искането … за … чл. 24, ал. 7 в частта „…“ от Закона …“ (КС Решение № 4/2025,
    # ДВ бр. 37/2025, ЗОЗЗ): what the court did not rule on is not voided
    r"(?P<what>.*?)(?=Обявява|Установява|Отхвърля|Отклонява|Отменя|Прекратява|Оставя|Осъжда|"
    r"Решението\s+(?:може|подлежи|е\s+подписано)|$)",
    re.S,
)
#: A ruling of the Supreme Administrative Court on a regulation ("Решение № 10037 от 1
#: юли 2019 г. по административно дело № 10108 от 2017 г.", ДВ бр. 57/2020): "Отменя
#: разпоредбата на чл. 87а … от Правилника …" annuls the provision (АПК чл. 193, ал. 1).
_VAS_RE = re.compile(r"по\s+административно\s+дело\s+№")


def is_vas_ruling(lines: list[str]) -> bool:
    """A ВАС ruling, by its title line (a КС ruling is "по конституционно дело")."""
    return any(_VAS_RE.search(x) for x in lines[:3])


#: "… от Закона за медиацията и на чл. 78а …": where the previous act's list ends.
_OTHER_ACT_RE = re.compile(r"\s+(?:от|на)\s+(?:Закона|Кодекса|[А-Я][а-я]+ия\s)[^,;]*?\s+и\s+на\s+")
_PART_RE = re.compile(r"в\s+частта|думите|думата|изречение|текста\s+„", re.I)


#: "/обн. ДВ бр. 53 от 2014 г., посл. доп. …/": the court's older rulings put the
#: promulgation between slashes, not parentheses.
_SLASH_NOTE_RE = re.compile(r"/\s*(?:обн|ДВ|посл|изм)[^/]*/")


def _strip_parens(text: str) -> str:
    text = _SLASH_NOTE_RE.sub("", text)
    out, depth = [], 0
    for ch in text:
        if ch == "(":
            depth += 1
        elif ch == ")" and depth:
            depth -= 1
        elif depth == 0:
            out.append(ch)
    return "".join(out)


#: A designator voided only in part: "ал. 3 в частта „…“", "чл. 280, ал. 1 в частта
#: относно думата „съществен“", "чл. 5, изречение второ".
_PARTIAL_RE = re.compile(
    # "чл. 251г1, ал. 1, изречение второ" (КС Решение № 15/2020, ДВ бр. 101/2020, ЗЕС): an
    # article suffixed by a letter and a figure (precision round 12)
    r"(?:,\s*)?(?P<d>(?:чл\.|ал\.|т\.|§)\s*\d+(?:[а-я]\d*)?(?:\s+и\s+\d+[а-я]?)?)"
    r"(?P<p>(?:,?\s+(?:изр\.|изречение)\s+\w+)?\s+(?:в\s+частта\s*(?:относно\s+\S+\s*)?"
    r"|относно\s+(?:думата|думите)\s*)„[^“]*“"
    r"|,?\s+(?:изр\.|изречение)\s+\w+)"
)
_ART_RE = re.compile(r"(?:чл\.|§)\s*\d+(?:[а-я]\d*)?")


def _rank(designator: str) -> int:
    """чл./§ 0, ал. 1, т. 2: the level of a designator ("ал. 3")."""
    m = re.match(r"\s*(чл\.|§|ал\.|т\.)", designator)
    return {"чл.": 0, "§": 0, "ал.": 1, "т.": 2}[m.group(1)] if m else 9


#: The designators right before a partial one ("чл. 178, ал. 3, " before "т. 5").
_LEAD_RE = re.compile(
    r"(?P<chain>(?:чл\.|§)\s*\d+(?:[а-я]\d*)?(?:\s*,\s*(?:ал\.|т\.)\s*\d+[а-я]?)*?)\s*,\s*$"
)
#: The qualifier after the act's name: "… от Наказателния кодекс в частта „и когато …“",
#: "… относно думите „…“"; group ``q`` is the quoted phrase, if quoted.
_TRAILING_PART_RE = re.compile(
    r"\s*,?\s*(?:в\s+частта(?:\s+(?:ѝ|й|му|им))?"
    r"(?:\s*,?\s*относно\s+(?:думата|думите|израза)|\s*,\s*в\s+която\s+е\s+посочено\s*:)?"
    r"|относно\s+(?:думата|думите|израза))\s*(?:„(?P<q>[^“”]*)[“”])?"
)
#: "в частта „X“" (optionally "относно думата") with nothing else: the words X.
_QUOTED_PART_RE = re.compile(
    r"(?:,?\s+(?:изр\.|изречение)\s+(?P<s>\w+))?"
    r"\s+(?:в\s+частта(?:\s+(?:ѝ|й|му|им))?\s*(?:относно\s+(?:думата|думите)\s*)?"
    r"|относно\s+(?:думата|думите)\s*)„(?P<q>[^“”]*)[“”]\s*$"
)


#: "… от Закона за държавната собственост, и чл. 27 …": the end of another act's list
#: inside a chunk; our provisions follow it.
_ACT_MENTION_RE = re.compile(
    r"\s(?:от|на)\s+(?:Закона|Закон|Кодекса|Правилника|Наредбата|Наредба|Конституцията"
    r"|[А-Я][а-я-]+(?:ия|ния|ския|ата)\s+(?:процесуален\s+)?кодекс)\b"
)
#: "… изменен с § 3 от Закона за изменение и допълнение на <our act>": a description of
#: how our provision came about, not a voiding of the amending act.
_HOW_MADE_RE = re.compile(
    r"(?:създаден|изменен|отменен)\w*\s+с\s+§\s*\d+[а-я]?(?:,\s*т\.\s*\d+)?"
    r"(?:,\s*б\.\s*„?[а-я]“?)?\s+от\s+(?:преходните\s+и\s+заключителните\s+разпоредби\s+на\s+)?"
    r"Закона\s+за\s+(?:изменение|допълнение)(?:\s+и\s+(?:изменение|допълнение))?$",
    re.I,
)
#: "… с които е изменена разпоредбата на чл. 169, ал. 4 …": the ruling voids provisions
#: of another (amending) act; ours are only named as what they changed.
_WHICH_RE = re.compile(r"\bс\s+(?:които|който|която|което)\b")
#: "изразът „…“ от разпоредбата на чл. 3, ал. 2": the quoted words come first.
_PHRASE_FIRST_RE = re.compile(
    r"^\s*(?:изразът|израза|думите|думата|текстът|текста)\s*„(?P<q>[^“”]*)[“”]\s+"
    r"(?:от|в)\s+(?:разпоредбата\s+на\s+)?"
)
#: Partial voiding of several provisions at once, or by several quotes: never guessed.
_MANY_PARTS_RE = re.compile(r"в\s+частите|във\s+всяка\s+от|[“”]\s*(?:,|и)\s*„")
#: "ал. 3 на чл. 55": written the other way round.
#: or a list of them, "ал. 4 и ал. 5 на чл. 61с" (КС Решение № 5/2012, ЗМДТ)
_INVERTED_RE = re.compile(
    r"(?<!\w)((?:ал\.|т\.)\s*\d+[а-я]?(?:(?:,|\s+и)\s+(?:ал\.|т\.)\s*\d+[а-я]?)*)"
    r"\s+на\s+(чл\.\s*\d+[а-я]?)"
)
#: One provision, or a list of them, with all the words the ruling strikes from each: "чл. 29,
#: ал. 2, т. 1 и 2 в частите им „и 4“", "чл. 169, ал. 1 в частите „или юридическо“ и „или
#: едноличен търговец“", "… в частта „…“ във всяка от трите разпоредби" (КС Решение № 5/2021)
_STRUCK_RE = re.compile(
    r"\s*(?:на\s+)?(?P<units>(?:чл\.|§)[^„“]*?)"
    r"(?:\s+в\s+част(?:та|ите)(?:\s+(?:ѝ|й|му|им))?\s*"
    r"(?P<quotes>„[^„“”]*[“”](?:\s*(?:,|и)\s*„[^„“”]*[“”])*)"
    r"(?:\s+във\s+всяка\s+от\s+\w+\s+разпоредби)?)?\s*,?\s*"
)
_NEXT_UNIT_RE = re.compile(r"\s*;\s*(?:и\s+)?|\s*,?\s+(?:както\s+)?и\s+(?=(?:на\s+)?(?:чл\.|§))")


def _letter_ranges(text: str) -> tuple[str, bool]:
    """ "чл. 250а – чл. 250е" → "чл. 250а, чл. 250б, … чл. 250е" (the units between share
    the number and take the letters in order). A range across й, ъ or ь, or across
    numbers, cannot be read without the act: the second value says so."""
    ambiguous = False

    def one(m: re.Match[str]) -> str:
        nonlocal ambiguous
        n, a, b = m.group("n"), m.group("a"), m.group("b")
        i, j = BG_ALPHABET.find(a), BG_ALPHABET.find(b)
        letters = BG_ALPHABET[i : j + 1]
        if i < 0 or j <= i or set(letters) & set("йъь"):
            ambiguous = True
            return m.group(0)
        return ", ".join(f"чл. {n}{x}" for x in letters)

    out = re.sub(
        r"чл\.\s*(?P<n>\d+)(?P<a>[а-я])\s*[-–—]\s*(?:чл\.\s*)?(?P=n)(?P<b>[а-я])(?![а-я])",
        one,
        text,
    )
    if re.search(r"чл\.\s*\d+[а-я]?\s*[-–—]\s*(?:чл\.\s*)?\d+[а-я]", out):
        ambiguous = True
    return out, ambiguous


def _partial_op(
    k: int, raw: str, targets: list[Any], phrase: str | None, sentence: str | None = None
) -> list[AmendOp]:
    """Words quoted by the ruling are struck from each provision it names with them
    ("чл. 164, ал. 3 и 6 в частта „съдия или прокурор, който“", КС Решение № 10/2011),
    within the sentence it names ("чл. 28, ал. 1, изречение първо относно думите „…“",
    КС Решение № 6/2021); the engine checks the words are there. Any other partial
    voiding is logged, not guessed."""
    if phrase and phrase.count("„") == phrase.count("“") + 1:
        # „… по глава четвърта „а“;“: one mark closes both quotes (КС Решение № 9/2026)
        phrase += "“"
    if phrase or sentence:
        # a sentence with no words quoted is voided whole (КС Решение № 13/2021: "чл. 64,
        # ал. 2, изречение второ" of НПК)
        return [AmendOp(kind="delete-words", unit=f"т. {k}", raw=raw, targets=[t], old=phrase,
                        note="ks-voided-words", sentence=sentence)
                for t in targets]  # fmt: skip
    return [AmendOp(kind="unparsed", unit=f"т. {k}", raw=raw, targets=targets,
                    note="partial unconstitutionality")]  # fmt: skip


def _mask_quotes(text: str) -> str:
    """``text`` with its quoted words blanked, positions kept."""
    return re.sub(r"„[^“”]*[“”]", lambda q: "_" * len(q.group(0)), text)


#: "приета с § 28 от Постановление № 42 …": how the act or the provision was made
_MADE_WITH_RE = re.compile(r"\bс(?:ъс)?\s+(?:чл\.|§)[^;„]*?\s+(?:от|на)\s+")
#: where the ruling's sentence ends: what follows (the next point, the separate opinions) says
#: nothing of our provision
_SENTENCE_END_RE = re.compile(
    r"(?<!\bг)(?<!\bобн)(?<!\bизм)(?<!\bдоп)(?<!\bпосл)(?<!\bбр)\.\s+(?=[А-Я\d])"
    r"|\s(?=(?:Отхвърля|Обявява|Отменя|Оставя|Решението|Председател|Съди[ия]|Особен|ОСОБЕН)\w*\b)"
)
_NEXT_LIST_RE = re.compile(r"(?:[;,]|\s+и)\s+(?:и\s+)?(?:на\s+)?(?:чл\.|Член|член|§)\s*\d")


def _part_named_later(rest: str, sentence: bool = False) -> bool:
    """Whether the ruling limits the voiding after a description of the act: "Отменя чл. 64,
    ал. 3 от Правилника …, приета с § 28 от Постановление № 42 от 10.03.2020 г. …, в частта
    относно думите: „…“" (ВАС, ДВ бр. 61/2025, ППЗМИП). ``rest`` is what follows the act's
    name; a part said of the next list of provisions or after the ruling's sentence is not of
    ours. With ``sentence`` the provision is itself a sentence of a unit ("чл. 96, ал. 3,
    изречение второ …, в частта, с която: „Допуска се … пешеходци.“", ДВ бр. 107/2023, ППЗДвП):
    quoting that whole sentence limits nothing."""
    if sentence:
        rest = re.sub(r"\bв\s+частта,?\s+с\s+която:?\s*„[А-Я][^“”]*[.!?][“”]", " ", rest)
    rest = _mask_quotes(rest)
    if stop := _SENTENCE_END_RE.search(rest):
        rest = rest[: stop.start()]
    rest = _MADE_WITH_RE.sub(" ", rest)
    end = _NEXT_LIST_RE.search(rest)
    rest = rest[: end.start()] if end else rest
    return re.search(r"\bв\s+част(?:та|ите)\b|\bотносно\s+(?:дум|израз|текст)", rest) is not None


def _struck_one_by_one(k: int, raw: str, chunk: str) -> list[AmendOp] | None:
    """The ops of a list of provisions, each voided whole or with its own words in quotes
    (:data:`_STRUCK_RE`); ``None`` when any of it reads otherwise."""
    pieces, at = [], 0
    for m in _NEXT_UNIT_RE.finditer(_mask_quotes(chunk)):
        pieces.append(chunk[at : m.start()])
        at = m.end()
    pieces.append(chunk[at:])
    ops: list[AmendOp] = []
    for piece in pieces:
        pm = _STRUCK_RE.fullmatch(piece)
        if pm is None or _PART_RE.search(pm["units"]) or re.search(r"\bизр\.", pm["units"]):
            return None
        if not (targets := _expand(_citations(pm["units"]))):
            return None
        if pm["quotes"] is None:
            ops.append(AmendOp(kind="repeal", unit=f"т. {k}", raw=raw, targets=targets,
                               note="ks-voided"))  # fmt: skip
        for words in re.findall(r"„([^„“”]*)[“”]", pm["quotes"] or ""):
            ops += _partial_op(k, raw, targets, words)
    return ops


def _split_partial(chunk: str) -> tuple[str, list[tuple[str, str | None, str | None]]]:
    """The chunk without its partially voided designators, and those designators as
    stand-alone citations ("чл. 217, ал. 3") with the quoted words, if that is all the
    qualifier says. When the partial designator is the only
    one under its article ("чл. 280, ал. 1 в частта …"), the article goes with it."""
    parts: list[tuple[str, str | None, str | None]] = []
    cuts: list[tuple[int, int]] = []
    for m in _PARTIAL_RE.finditer(chunk):
        d, start = m.group("d"), m.start()
        if not d.startswith(("чл.", "§")):
            # "чл. 178, ал. 3, т. 5 в частта …": the designator directly before carries
            # the path down to it (article and paragraph), and goes with it
            if lead := _LEAD_RE.search(chunk, 0, m.start("d")):
                # only the levels above it: in "чл. 217, ал. 2, ал. 3 в частта …" the
                # sibling ал. 2 stays voided whole
                segs = [x.strip() for x in lead.group("chain").split(",")]
                keep: list[str] = []
                for x in segs:
                    if _rank(x) >= _rank(d):
                        break
                    keep.append(x)
                d = ", ".join([*keep, d])
                if len(keep) == len(segs):
                    start = lead.start()
            elif arts := list(_ART_RE.finditer(chunk, 0, m.start("d"))):
                d = f"{arts[-1].group(0)}, {d}"
        q = _QUOTED_PART_RE.match(m.group("p"))
        sent = q.group("s").lower() if q and q.group("s") else None
        if q is None and (ms := re.fullmatch(r",?\s+(?:изр\.|изречение)\s+(\w+)", m.group("p"))):
            sent = ms.group(1).lower()  # "чл. 64, ал. 2, изречение второ": the sentence
        parts.append((d, q.group("q") if q else None, sent))
        end = m.end()
        if q is not None and (
            ms := re.match(r"\s+и\s+(?:изр\.|изречение)\s+(\w+)(?=\s*(?:[,;]|$))", chunk[end:])
        ):
            # "ал. 10, изречение първо в частта „…“ и изречение второ" (КС Решение № 9/2026,
            # ЗАРИДСНПНП): the second sentence of the same unit goes whole
            parts.append((d, None, ms.group(1).lower()))
            end += ms.end()
        cuts.append((start, end))
    whole = chunk
    for a, b in reversed(cuts):
        whole = whole[:a] + whole[b:]
    whole = re.sub(r",\s*(?=и\s)", " ", whole)
    return whole, parts


#: "Обявява за противоконституционни следните разпоредби от Закона за администрацията (ДВ,
#: бр. 130 от 1998 г.): – чл. 20, ал. 6 в частта ѝ относно думите „…“; – чл. 29, ал. 5, и –
#: § 1 от преходните и заключителните разпоредби." (КС, Решение № 2/1999, ДВ бр. 8/1999):
#: the act first, then its provisions in a dashed list
_LISTED_RE = re.compile(
    # or after "и за несъответстващи на международните договори, по които България е страна," and
    # with semicolons (КС Решение № 11/2011, ЗДС)
    r"Обявява\s+за\s+противоконституцион\w*\s+(?:и\s+за\s+несъответств\w+\s+на\s+[^:„]*?,\s*)?"
    r"следните\s+разпоредби\s+(?:от|на)\s+"
    r"(?P<act>[^():]+?)\s*(?:\([^()]*\))?\s*:\s*(?P<items>(?:[–—-]|чл\.|§).*?)"
    r"(?=\s+(?:Обявява|Отхвърля|Отклонява|Отменя|Прекратява|Оставя)\b|$)",
    re.S,
)


def _one_by_one(text: str) -> str:
    """A dashed list of an act's provisions (:data:`_LISTED_RE`) as one voiding each, the
    act named after each provision and its qualifier after the act, as rulings write it."""

    def each(m: re.Match[str]) -> str:
        out = []
        sep = r"\s*[–—-]\s*(?=чл\.|§|ал\.)" if m["items"][0] in "–—-" else (
            r";\s*(?=чл\.|§)|\s+и\s+(?=§\s*\d+\s+от\s+Закона\s+за\s+изменение)"
        )  # fmt: skip
        for part in re.split(sep, m["items"]):
            item = re.sub(r"[;.,]?\s*(?:,\s*)?(?:и)?\s*$", "", part.strip(" –—-")).strip()
            if not item:
                continue
            if re.match(r"§\s*\d+\s+от\s+Закона\s+за\s+изменение", item):
                out.append(f"Обявява за противоконституционен {item}.")  # of an amending act
                continue
            q = re.search(r"\s+(?:в\s+частта|относно\s+думат?[аи])", item)
            what, qual = (item[: q.start()], item[q.start() :]) if q else (item, "")
            out.append(f"Обявява за противоконституционни {what} от {m['act']}{qual}.")
        return " ".join(out)

    return _LISTED_RE.sub(each, text)


#: "3. Параграф 1, т. 1, буква „а“ от преходните и заключителните разпоредби в частта, с
#: която към чл. 2, ал. 1 от Закона за възстановяване собствеността … се добавя „по Закона за
#: конфискуване … бр. 62 от 1988 г.)." (КС Решение № 4/1998, ДВ бр. 30/1998, on the ЗОСОИ):
#: the words another act added to a unit of ours; the quote may close only with the point
_ADDED_RE = re.compile(
    r"в\s+частта,?\s+с\s+която\s+към\s+(?P<unit>(?:чл\.|§)[^„]*?)\s+от\s+(?P<act>[^„]+?)\s+"
    r"се\s+(?:добавя|добавят|създава)\s+(?:думите\s+|текстът\s+)?„(?P<q>.*?)(?:“|(?=\.?\s+\d+\.\s)"
    r"|(?=\.?\s*$))",
    re.S,
)


def _added_to_ours(what: str, names: list[str], k: int) -> list[AmendOp]:
    """The words a ruling voids where another act, in the part voided, added them to a unit
    of ours (:data:`_ADDED_RE`): struck from it (``delete-words``, note
    ``ks-voided-words``). Empty when the ruling's provisions are ours or no such part is
    named."""
    out: list[AmendOp] = []
    for m in _ADDED_RE.finditer(what):
        act = " ".join(m["act"].split())
        if not any(act.startswith(n) for n in names):
            continue
        targets = _expand(_citations(m["unit"]))
        words = m["q"].strip()
        if words.endswith(".") and words.count("(") == words.count(")"):
            words = words[:-1].rstrip()
        if len(targets) != 1 or not words:
            continue
        out.append(AmendOp(kind="delete-words", unit=f"т. {k}", raw=f"Обявява за "
                           f"противоконституционна частта, с която към {m['unit'].strip()} от "
                           f"{act} се добавя „{words}“", targets=targets, old=words,
                           note="ks-voided-words"))  # fmt: skip
    return out


#: "… и раздел ІІ „Обезщетение за ползване на имот – частна собственост“ в глава трета" (КС
#: Решение № 6/2013, ДВ бр. 65/2013, ЗДС): a whole раздел, by its heading; чл. 41а – 41д
#: stayed in force (curation, wave 1)
_SECTION_VOID_RE = re.compile(
    r"\bраздел\s+(?P<sec>[IVXІ]+[а-я]?)(?:\s+„[^“]*“)?\s+(?:в|от|на)\s+глава\s+(?P<chap>[а-я]+)\b"
)

_ZONES = {
    "ПЗР": "преходните и заключителните разпоредби",
    "ДР": "допълнителните разпоредби",
    "ЗР": "заключителните разпоредби",
}
_ZONE_SHORT_RE = re.compile(r"(§\s*\d+[а-я]?(?:,\s*(?:ал|т)\.\s*\d+)*)\s+(?:от\s+)?(ПЗР|ДР|ЗР)\b")


#: "Отменя частично нормата на чл. 295, ал. 6 от Правилника …, като след израза „а за адвокатите
#: – “ отпада съюзът „и“." (ВАС Решение № 7268/2012, ДВ бр. 43/2012): one word goes, found by the
#: words before it
_FALLS_AFTER_RE = re.compile(
    r"като\s+след\s+(?:израза|думите|думата)\s+„(?P<after>[^„“]+)“\s+отпада(?:т)?\s+"
    r"(?:съюзът|думата|думите|изразът)\s+„(?P<gone>[^„“]+)“"
)


def ks_ops(lines: list[str], names: list[str]) -> list[AmendOp]:
    """Ops (``repeal`` with note ``ks-voided``, or ``unparsed``) that the ruling in
    ``lines`` imposes on the act called by any of ``names`` (genitive forms)."""
    text = normalize_inline(" ".join(lines))
    # "§ 1 от Закона за изменение и допълнение на Гражданскопроцесуалния кодекс" (КС Решение №
    # 3/2008, ДВ бр. 63/2008; № 15/2010, бр. 5/2011): the code under its other name
    if not any("Гражданскопроцесуалния" in x for x in names):
        text = re.sub(
            r"\bГражданскопроцесуалния\s+кодекс\b", "Гражданския процесуален кодекс", text
        )
    # "чл. 143, ал. 1, предл. второ от ЗДвП" (КС Решение № 11/2021, ДВ бр. 84/2021): the second
    # sentence of the алинея (the engine refuses it where the unit has no such sentence)
    text = re.sub(
        r"((?:чл|ал|т)\.\s*\d+[а-я]?),?\s+предл(?:\.|ожение)\s+(първо|второ|трето|четвърто)\b",
        r"\1, изречение \2",
        text,
    )
    text = _one_by_one(text)
    # „§ 6 ПЗР на ЗДС“ (КС Решение № 7/2001, ДВ бр. 38/2001): the zone in full, as the citation
    # reader knows it
    text = _ZONE_SHORT_RE.sub(lambda z: f"{z[1]} от {_ZONES[z[2]]}", text)
    m = _OPERATIVE_RE.search(text)
    if m is None:
        return []
    ops: list[AmendOp] = []
    for k, v in enumerate(_VOIDS_RE.finditer(m.group("body")), start=1):
        # a ruling of the ВАС annuls („Отменя чл. 87а … от Правилника“); it declares nothing
        # unconstitutional, and the step is recorded in the words of ДВ
        annuls = v.group(0).startswith("Отменя")
        voids = "Отменя" if annuls else "Обявява за противоконституционни"
        voids_f = "Отменя" if annuls else "Обявява за противоконституционна"
        if added := _added_to_ours(v.group("what"), names, k):
            # provisions of another act, one of which put words into ours: those words go
            ops += added
            continue
        what = _strip_parens(v.group("what"))
        if falls := _FALLS_AFTER_RE.search(what):
            hit = next((what.index(n) for n in names if n in what), None)
            cited = _expand(_citations(what[:hit])) if hit is not None else []
            if len(cited) == 1:
                kept = falls["after"].strip()
                gone = falls["gone"].strip()
                ops.append(AmendOp(kind="replace-words", unit=f"т. {k}",
                                   raw=f"Отменя {what.strip()}",
                                   targets=cited, old=f"{kept} {gone}", new=kept))  # fmt: skip
            continue
        if mw := re.search(r"\bв\s+(?:редакцията|редакция)\s+(?:след|преди|с|по)\b", what):
            # "чл. 84а, ал. 1, т. 1 … в редакция след промените, осъществени с § 14 …" (КС
            # Решение № 3/2019, ДВ бр. 23/2019, ЗДСл): one wording of the units voided, the
            # earlier one stays; the units are not voided whole (logged, not applied)
            names_hit = next((n for n in names if n in what), None)
            if names_hit is not None:
                targets = _expand(_citations(what[: mw.start()]))
                ops.append(AmendOp(kind="unparsed", unit=f"т. {k}",
                                   raw=f"{voids} {what.strip()}",
                                   targets=targets, note="voids a wording"))  # fmt: skip
            continue
        # one list of provisions per act: "… от <act>" ends it. An act named in the words the
        # ruling quotes is not one („… нарушения на чл. 15 от Закона за защита на
        # конкуренцията“, КС Решение № 8/2026 on ЗЕС)
        for am in re.finditer(r"\s+(?:от|на)\s+(?=[А-Я])", _mask_quotes(what)):
            tail = what[am.end() :]
            name = next((n for n in names if tail.startswith(n)), None)
            if name is None:
                continue
            before = what[: am.start()]
            if _HOW_MADE_RE.search(before):
                continue  # "изменен с § 3 от Закона за изменение … на <our act>"
            if re.search(
                r"разпоредби\s+(?:на|от)\s+Закона\s+за\s+(?:изменение|допълнение)", before[-90:]
            ):
                continue  # a transitional provision of the amending act, not of ours
            if re.fullmatch(
                r"\s*Закона\s+за\s+(?:изменение|допълнение)(?:\s+и\s+(?:изменение|допълнение))?",
                before,
            ):
                # "Обявява за противоконституционен Закона за изменение на Закона за
                # Националния архивен фонд (обн., ДВ, бр. 103 от 2009 г. …)" (КС, ДВ бр.
                # 43/2010): the whole amending law
                ops.append(AmendOp(kind="unparsed", unit=f"т. {k}",
                                   raw=f"Обявява за противоконституционен {what.strip()}",
                                   note="voids an amending law"))  # fmt: skip
                continue
            if re.search(r"(?:изменение|допълнение)$", before):
                # "§ 1 от Закона за изменение … на <our act>": voiding an amendment revives
                # the text it changed; the engine cannot replay that, so it is logged
                # "§ 1 и § 2 от Закона за изменение …" (КС Решение № 15/2010): each its own
                two = re.match(r"\s*(?P<a>§\s*\d+)\s+и\s+(?P<b>§\s*\d+)(?P<rest>\s+от\s.*)$", what,
                               re.S)  # fmt: skip
                each = [two["a"] + two["rest"], two["b"] + two["rest"]] if two else [what]
                ops += [AmendOp(kind="unparsed", unit=f"т. {k}",
                                raw=f"{voids_f} {x.strip()}",
                                note="voids an amending provision") for x in each]  # fmt: skip
                continue
            # the qualifier may follow the act's name directly or after a clause about how
            # the provision was made ("…, създадена с § 3, т. 4 от …, относно думите „…“"),
            # but never past the next provision
            seg_end = re.search(
                r"(?:;|\s(?:и\s+)?(?:на\s+)?(?:чл\.|Член|член|§)\s*\d)",
                _mask_quotes(what)[am.end() + len(name) :],
            )
            seg = what[
                am.end() + len(name) : am.end()
                + len(name)
                + (seg_end.start() if seg_end else len(what))
            ]
            after = _TRAILING_PART_RE.match(seg) or (
                _TRAILING_PART_RE.search(seg)
                if re.match(r"\s*,\s*(?:създаден|изменен)", seg)
                else None
            )
            chunk = what[: am.start()]
            # the provisions of our act follow the previous act's name ("… и на чл. 78а")
            chunk = _OTHER_ACT_RE.split(chunk)[-1]
            # quoted words may name acts too („… чл. 15 от Закона за защита на конкуренцията“)
            masked = _mask_quotes(chunk)
            if mentions := list(_ACT_MENTION_RE.finditer(masked)):
                # "… от Закона за държавната собственост, и чл. 27, ал. 1": ours start at
                # the first designator after the other act's name
                rest = chunk[mentions[-1].end() :]
                if _WHICH_RE.search(rest):
                    ops.append(AmendOp(kind="unparsed", unit=f"т. {k}",
                                       raw=f"{voids_f} {what.strip()}",
                                       targets=_expand(_citations(rest)),
                                       note="voids an amending provision"))  # fmt: skip
                    continue
                lead = re.search(r"(?:,\s*|\s+и\s+)(?:на\s+)?(?=(?:чл\.|член|§))", rest)
                chunk = rest[lead.end() :] if lead else ""
            chunk = _INVERTED_RE.sub(r"\2, \1", chunk)
            chunk = re.sub(r",?\s*(?:създаден|изменен)\w*\s+с\s+§.*$", "", chunk)
            chunk, ranged = _letter_ranges(chunk)
            phrase_first = _PHRASE_FIRST_RE.match(chunk)
            if phrase_first:
                chunk = chunk[phrase_first.end() :]
            raw = f"{voids} {chunk.strip()} от {name}"
            if (
                ranged
                or _MANY_PARTS_RE.search(chunk)
                or (after is not None and _MANY_PARTS_RE.search(after.group(0)))
            ):
                struck = None if ranged or after else _struck_one_by_one(k, raw, chunk)
                if struck:
                    ops += struck
                    continue
                if targets := _expand(_citations(chunk)):
                    ops.append(AmendOp(kind="unparsed", unit=f"т. {k}", raw=raw, targets=targets,
                                       note="partial unconstitutionality"))  # fmt: skip
                continue
            if phrase_first:
                if targets := _expand(_citations(chunk)):
                    ops += _partial_op(k, raw, targets, phrase_first.group("q"))
                continue
            whole, partial = _split_partial(chunk)
            parts = [(t, q, sent) for d, q, sent in partial for t in [_expand(_citations(d))] if t]
            wt = _expand(_citations(whole))
            if any(is_prefix(w, t) for w in wt for pt, _, _ in parts for t in pt):
                # a unit voided whole and in part at once ("чл. 251 в, ал. 2, изречение
                # второ" leaves "чл. 251" behind): the chunk was not split right
                for t in [wt, *(pt for pt, _, _ in parts)]:
                    ops.append(AmendOp(kind="unparsed", unit=f"т. {k}", raw=raw, targets=t,
                                       note="partial unconstitutionality"))  # fmt: skip
                continue
            if after is None and _part_named_later(
                what[am.end() + len(name) :], sentence=not wt and all(s for _, _, s in parts)
            ):
                # never the whole unit when the ruling speaks of a part of it further on
                if targets := [*wt, *(t for pt, _, _ in parts for t in pt)]:
                    ops.append(AmendOp(kind="unparsed", unit=f"т. {k}", raw=raw, targets=targets,
                                       note="partial unconstitutionality"))  # fmt: skip
                continue
            for hs in _SECTION_VOID_RE.finditer(whole if after is None else ""):
                chap = parse_heading(f"Глава {hs['chap']}")
                sect = parse_heading(f"Раздел {hs['sec']}")
                if chap is not None and sect is not None:
                    ops.append(AmendOp(kind="repeal", unit=f"т. {k}", raw=raw,
                                       targets=[(chap[0], sect[0])], note="ks-voided"))  # fmt: skip
            if targets := wt:
                if after is not None:
                    # the qualifier follows the act's name: it covers the whole list
                    q = after.group("q")
                    if _PART_RE.search(whole) or re.search(r"изр\.|изречение", whole):
                        q = None
                    ops += _partial_op(k, raw + after.group(0), targets, q)
                elif _PART_RE.search(whole):
                    ops.append(AmendOp(kind="unparsed", unit=f"т. {k}", raw=raw, targets=targets,
                                       note="partial unconstitutionality"))  # fmt: skip
                else:
                    ops.append(AmendOp(kind="repeal", unit=f"т. {k}", raw=raw, targets=targets,
                                       note="ks-voided"))  # fmt: skip
            for ptargets, q, sent in parts:
                ops += _partial_op(k, raw, ptargets, q, sent)
    # what the ВАС annuls is „отменено“, not „обявено за противоконституционно“ (АПК чл. 193)
    return [
        replace(o, note="vas-annulled")
        if o.note == "ks-voided" and (o.raw or "").startswith("Отменя")
        else o
        for o in ops
    ]


__all__ = ["ks_ops"]
