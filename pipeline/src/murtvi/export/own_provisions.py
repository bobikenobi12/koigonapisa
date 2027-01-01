# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The §§ of an amending law (or постановление) that are its own: transitional and final rules,
definitions, duties it sets. They amend no act, so nothing of them is in the acts they stand
beside („§ 19. Текущите процедури …, се довършват по досегашния ред.“, ДВ бр. 12/2017 on ЗООС).

Each § of a material has one of three fates: it amends an act (:data:`AMENDS`), says only when the
material takes effect (:data:`IN_FORCE`), or is its own (:data:`OWN`). :func:`gaps` names the
numbers missing between them, so that a § the program lost stops the export and is not a silence.

The text is ДВ's, cut from the lines as they came. A tag (:func:`tags`) says what the wording
speaks of and is used only for the order; every own § is given, tagged or not. Nothing here says
which text applies to a case."""

from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import dataclass, field

from murtvi.amend.instructions import Instruction, split_instructions
from murtvi.legal.alphabet import index_letter
from murtvi.legal.paths import parse_zone
from murtvi.model import Segment
from murtvi.parse.amending import says_in_force

AMENDS = "amends"
IN_FORCE = "in-force"
OWN = "own"

PENDING = "pending-cases"
APPLIES = "applies-from"
DEADLINE = "deadline"

#: what an instruction is done to, as the subject or after „в“: a part of an act, or a whole act
_PART = (
    r"(?:чл(?:ен|енове|енът)?\b|ал(?:инея|инеи|инеята)?\b|т(?:очка|очки|очката)?\b|§|параграф\w*|"
    r"бук(?:ва|ви)\b|приложени\w+|глав[аи]\b|раздел\w*|дял\w*|част\b|заглавие\w*|наименовани\w+|"
    r"изречени\w+|допълнителн\w+\s+разпоредб\w+|преходн\w+\s+(?:и\s+заключителн\w+\s+)?разпоредб\w+|"
    r"заключителн\w+\s+разпоредб\w+|текст\w*|основани\w+|дум(?:а|и|ата|ите)\b|забележк\w+|"
    r"колон\w+|ред(?:ове)?\b|таблиц\w+|абревиатур\w+|числ\w+|цифр\w+)"
)
_ACT = (
    r"(?:закон\w*|кодекс\w*|правилник\w*|наредб\w+|постановлени\w+|тарифа\w*|устав\w*|"
    r"устройствен\w+|указ\w*|решение\w*)"
)
_DOES = (
    r"(?:се\s+(?:изменят?|заменят?|отменят?|създават?|правят|добавят?|заличават?|поправят?|"
    r"допълват?)|(?:да\s+)?се\s+(?:заменят?|заличат?|чете)\b|става(?:т)?\b|отпада(?:т)?\b)"
)
#: up to the end of the sentence, the dots of „чл.“, „т.“, „бр.“, „г.“ and of numbers aside
_ON = (
    r"(?:[^.;:]|(?<=\b(?:чл|ал|бр|пр))\.|(?<=\b[тгс])\.|(?<=\d)\.(?=\d)|"
    r"(?<=\b(?:изм|доп|обн|отм|изр))\.|[;:](?=[^()]*\)))*?"
)
_AMENDS_RE = re.compile(
    # „В чл. 5 …“, „След чл. 10 се създават …“, „В Закона за … се правят следните изменения“
    rf"^\W*(?:\(\d+\)\s*)?(?:(?:навсякъде\s+)?(?:във?|в|след|към|пред)\s+"
    rf"(?:\w+\s+){{0,4}}?(?:{_PART}|{_ACT}){_ON}{_DOES}"
    # „Навсякъде в закона …“, „В останалите текстове … се заменят“
    rf"|навсякъде\b{_ON}{_DOES}"
    # „Член 9 се отменя“, „Досегашният чл. 5 става чл. 6“, „Закон за … се отменя“
    rf"|(?:досегашн\w+\s+)?(?:{_PART}|{_ACT}){_ON}{_DOES}"
    # „Този закон отменя Закона за туризма …“, „Този кодекс отменя: 1. …“
    rf"|(?:(?:този|настоящ\w+)\s+)?{_ACT}\s+отменя\b"
    # „Създава се чл. 5а“, „Отменят се: 1. Закон …“
    rf"|(?:създават?|отменят?|заличават?|добавят?)\s+се\b\s*:?.{{0,60}}?(?:{_PART}|{_ACT}|:))",
    re.IGNORECASE | re.DOTALL,
)
#: „Законът влиза в сила …“, „Параграф 2, § 3, § 5, т. 1 и 3 … влизат в сила …“
_FORCE_ONLY_RE = re.compile(
    rf"^\W*(?:този\s+|настоящ\w+\s+)?(?:{_ACT}|{_PART}|разпоредб\w+){_ON}\bвлиза(?:т)?\s+в\s+сила\b",
    re.IGNORECASE | re.DOTALL,
)
#: „Правилникът се приема на основание § 10 …“ (ППЗМИП): an annex printed after it is not its words
_BASIS_RE = re.compile(r"\bсе\s+(?:приема|издава)\w*\s+на\s+основание\b", re.IGNORECASE)
_PENDING_RE = re.compile(
    r"заварен|висящ|неприключ|незаверш|неприключен|по\s+досегашн\w+\s+(?:ред|услови|разпоред|правил)|"
    r"досегашни(?:я|те)\s+(?:ред|услови\w+|разпоредб\w+)|се\s+довършва|довършват\s+се|"
    r"запазва(?:т)?\s+действието|оста(?:ва|ват)\s+в\s+сила|станал\w*\s+подсъдн|"
    r"независимо\s+от\s+датата\s+на|продължава(?:т)?\b|"
    r"(?:издаде|сключе|получи|осъществява|извършва|назначе|придоби|учреде|разреше)\w*\s+"
    r"(?:[\w,]+\s+){0,8}?(?:до|преди)\s+(?:датата\s+на\s+)?влизане|"
    r"(?:до|преди)\s+(?:датата\s+на\s+)?влизане\w*\s+(?:му\s+)?в\s+сила\s+(?:на\s+\w+\s+\w+\s+)?са\b|"
    r"(?:започна|образува|подаде|откри|предяве)\w*\s+(?:[\w,]+\s+){0,6}?(?:до|преди)\b",
    re.IGNORECASE,
)
_APPLIES_RE = re.compile(
    r"се\s+прилага(?:т)?\b|прилага(?:т)?\s+се\b|възникнал\w*\s+(?:до|преди|след)\b", re.IGNORECASE
)
_DEADLINE_RE = re.compile(
    r"\bсрок\b.{0,120}?влизането\s+(?:му\s+|й\s+|им\s+)?в\s+сила|\bсрок\s+до\b",
    re.IGNORECASE | re.DOTALL,
)
_SEC_HEAD_RE = re.compile(r"§\s*(?:\.\s*)?(\d+)\s*([а-яa-z]?)[⁰¹²³⁴-⁹]*\s*\.?", re.IGNORECASE)
_SOLE_RE = re.compile(r"(?:Параграф|§)\s+единствен\w*\s*\.?", re.IGNORECASE)
#: what ends the last § of a part: the closing formula, a signature, an annex
_END_RE = re.compile(
    r"^(?:(?:Законът|Кодексът|Правилникът)\s+е\s+приет|Председател\s+на|"
    r"Министър(?:-председател)?\s*:|Министър-председател|Главен\s+секретар|"
    r"Приложени[ея]\b|ПРИЛОЖЕНИ[ЕЯ]\b|За\s+министър)"
)
#: the same on the line of the last § („… 2000 г. Кодексът е приет от ХХХVIII Народно събрание …“)
_ADOPTED_RE = re.compile(r"(?<=[.“])\s*(?:Законът|Кодексът)\s+е\s+приет\s+от\b.*$", re.DOTALL)
_ALIKE = str.maketrans("aceopxyAEOPCXBHKMT", "асеорхуАЕОРСХВНКМТ")


#: „… одобрен от … комисията.“ § 77. Създава се чл. 169а:“ (ДВ бр. 67/2003): the next § on the line
#: that closes the new text before it
_RUN_ON_RE = re.compile(r"(?<=[“”.;])\s+(?=§\s*\d+[а-я]?\s*\.\s*[А-Я(])")


def _zone_heads(lines: list[str]) -> list[str]:
    """„ПРЕХОДНИ И ЗАКЛЮЧИТЕЛНИ“ / „РАЗПОРЕДБИ“: one heading on two lines, on one."""
    out: list[str] = []
    for line in lines:
        if out and re.fullmatch(r"\s*РАЗПОРЕДБ[ИА]\s*", line, re.IGNORECASE):
            joined = f"{out[-1].strip()} {line.strip()}"
            if parse_zone(out[-1].strip()) is None and parse_zone(joined) is not None:
                out[-1] = joined
                continue
        out.append(line)
    return out


def _run_on(lines: list[str]) -> list[str]:
    """A § that stands after the end of another on one line, on its own line: only where its number
    is the next one, so that no citation is taken for a §."""
    out: list[str] = []
    last = 0
    for line in lines:
        rest = line
        while rest:
            if m := _SEC_HEAD_RE.match(rest):
                last = int(m[1])
            cut = next(
                (x for x in _RUN_ON_RE.finditer(rest)
                 if x.start() and (h := _SEC_HEAD_RE.match(rest, x.end()))
                 and int(h[1]) == last + 1),
                None,
            )  # fmt: skip
            if cut is None:
                out.append(rest)
                break
            out.append(rest[: cut.start()])
            rest = rest[cut.end() :]
    return out


@dataclass
class Provision:
    """One § of a material, as ДВ prints it."""

    label: str
    number: tuple[int, str]
    zone: str | None
    text: str
    fate: str
    tags: list[str] = field(default_factory=list)


def _key(text: str) -> str:
    """Letters and digits alone, look-alike ones as Cyrillic: to find a line again after the
    splitter repaired it."""
    return re.sub(r"[\W_]+", "", text.translate(_ALIKE)).lower()


_QUOTED_RE = re.compile(r"„[^„“”]*[“”]")
#: „(обн., ДВ, бр. … от … г.; изм., …)“: an act's history, no words of the §
_HISTORY_RE = re.compile(r"\((?:обн|ДВ|Обн|попр|изм)[^()]*\)")
_PARA_RE = re.compile(r"(?:(?<=\s)|^)(?=\(\d+\)\s)")


def _nodes(top: Instruction) -> Iterator[str]:
    """The words of a §'s instructions without what they quote. The inner quotes go first and the
    outer ones after them: of „думите „Фонд „Пътна инфраструктура“ се заменят“ ДВ closes one."""
    for n in top.walk():
        text = n.text
        while (less := _QUOTED_RE.sub(" ", text)) != text:
            text = less
        yield _HISTORY_RE.sub(" ", text)


def _own_rule(heads: list[str]) -> bool:
    """A § that amends and also sets a rule: „(1) Законът за … се отменя. (2) За издадените до
    влизането в сила … облигации се прилага …“ (idMat 171269), „… се отменят, а висящите
    производства по тези алинеи се прекратяват“ (101532)."""
    parts = [p for h in heads for p in _PARA_RE.split(h) if p.strip()]
    numbered = [p for p in parts if re.match(r"\(\d+\)\s", p)]
    return any(_PENDING_RE.search(p) for p in parts) or (
        len(numbered) > 1
        and numbered[0].startswith("(1)")
        and any(not _AMENDS_RE.search(p) and len(p) > 40 for p in numbered)
    )


def fate(top: Instruction) -> str:
    """What a § does. One that amends anything amends; a § is in force only when it says that and
    no more. One that amends and sets a rule as well is its own: to show it twice hides nothing."""
    heads = list(_nodes(top))
    if _BASIS_RE.search(heads[0]):
        return OWN
    if any(_AMENDS_RE.search(h) for h in heads) or any(n.payload for n in top.walk()):
        return OWN if _own_rule(heads) else AMENDS
    words = " ".join(heads)
    if (
        says_in_force(words)
        and _FORCE_ONLY_RE.search(words)
        and not _PENDING_RE.search(words)
        and not _APPLIES_RE.search(words)
    ):
        return IN_FORCE
    return OWN


def tags(text: str) -> list[str]:
    """What the wording of a § speaks of, for the order alone."""
    out = [(PENDING, _PENDING_RE), (APPLIES, _APPLIES_RE), (DEADLINE, _DEADLINE_RE)]
    return [name for name, rx in out if rx.search(text)]


def _starts(lines: list[str], tops: list[Instruction]) -> list[tuple[int, int] | None]:
    """(line, offset) in the untouched lines where each § begins: the next „§ N“ whose words are
    the instruction's. None: not found."""
    out: list[tuple[int, int] | None] = []
    at = (0, 0)
    for top in tops:
        want = _key(top.text)[:24]
        n = top.path[0].n
        hit = None
        for i in range(at[0], len(lines)):
            heads = [m for m in _SEC_HEAD_RE.finditer(lines[i]) if int(m[1]) == n]
            for m in [*heads, *(_SOLE_RE.finditer(lines[i]) if n == 1 else ())]:
                if (i, m.start()) < at:
                    continue
                words = " ".join([lines[i][m.end() :], *lines[i + 1 : i + 3]])
                # „§ 78. (1) В Закона за …“: the splitter leaves out the „(1)“ of such a §
                keys = [_key(words), _key(re.sub(r"^\s*\(1\)", "", words))]
                if any(x.startswith(want) or (want and x and want.startswith(x)) for x in keys):
                    hit = (i, m.start())
                    break
            if hit:
                break
        out.append(hit)
        if hit:
            at = (hit[0], hit[1] + 1)
    return out


def _missed(lines: list[str], tops: list[Instruction]) -> list[Instruction]:
    """The splitter's §§ with those it leaves to the reader of annexes („§ 36. Приложение № 20 …
    се изменя така:“, ДВ бр. 39/2008 on ППЗДДС) put back in their places: a line that begins with
    the number missing between two §§, „§“ itself left out at times („13. …“)."""
    out: list[Instruction] = []
    at = _starts(lines, tops)
    for k, top in enumerate(tops):
        last = out[-1].path[0].n if out else 0
        begin = next((x[0] for x in reversed(at[:k]) if x is not None), -1)
        here = at[k]
        for n in range(last + 1, top.path[0].n if here and last else 0):
            for i in range(begin + 1, here[0] if here else 0):
                m = _SEC_HEAD_RE.match(lines[i])
                if m and int(m[1]) == n:
                    seg = Segment(t="sec", n=n, zone=top.zone)
                    out.append(Instruction((seg,), lines[i][m.end() :].strip(), i, top.zone))
                    begin = i
                    break
        out.append(top)
    return out


def _cut(lines: list[str], start: tuple[int, int], end: tuple[int, int] | None) -> str:
    i, off = start
    j, stop = end if end else (len(lines), 0)
    got = [lines[i][off : stop if i == j else None]]
    for k in range(i + 1, min(j + 1, len(lines))):
        line = lines[k][:stop] if k == j else lines[k]
        bare = line.strip()
        if k < j and (parse_zone(bare) is not None or _END_RE.match(bare)):
            break
        if bare:
            got.append(line)
    return _ADOPTED_RE.sub("", "\n".join(x.strip() for x in got)).strip()


def _provision(
    lines: list[str],
    tops: list[Instruction],
    at: list[tuple[int, int] | None],
    k: int,
    what: str,
) -> Provision:
    seg = tops[k].path[0]
    letter = index_letter(seg.s) if seg.s else ""
    label = f"§ {seg.n}{letter}"
    text = ""
    if what != AMENDS:
        if (start := at[k]) is None:
            raise ValueError(f"{label}: not found in the material's lines")
        text = _cut(lines, start, next((x for x in at[k + 1 :] if x is not None), None))
    return Provision(
        label, (seg.n, letter), seg.zone, text, what, tags(text) if what == OWN else []
    )


def provisions(lines: list[str]) -> list[Provision]:
    """Every § of a material in its order, those that amend too (their text is left empty: it is
    in the acts). Raises when a § the splitter read is not found in the lines."""
    lines = _run_on(_zone_heads(lines))
    tops = _missed(lines, split_instructions(lines))
    at = _starts(lines, tops)
    if len(tops) == 1 and at[0] is None:
        # a correction („В Закона за … (ДВ, бр. 9 от 2003 г.) да се чете: …“): the splitter counts
        # it as § 1, ДВ gives it no §
        return []
    out: list[Provision] = []
    for k, top in enumerate(tops):
        seg = top.path[0]
        letter = index_letter(seg.s) if seg.s else ""
        what = fate(top)
        if out and at[k] is None and out[-1].number == (seg.n, letter):
            # „§ 78. (1) В Закона за … (2) В Закона за …“ (ДВ бр. 112/2001): the splitter makes an
            # instruction of each алинея; one of them that is a rule makes the § the law's own
            if what == OWN and out[-1].fate == AMENDS:
                out[-1] = _provision(lines, tops, at, k - 1, OWN)
            continue
        out.append(_provision(lines, tops, at, k, what))
    # a page of ДВ that gives the end of its text twice (idMat 196638)
    half = len(out)
    for k in range(1, len(out)):
        tail = [(p.label, p.text) for p in out[k:]]
        if tail == [(p.label, p.text) for p in out[k - len(tail) : k]] and any(
            p.text for p in out[k:]
        ):
            half = k
            break
    return out[:half]


def gaps(found: list[Provision]) -> list[str]:
    """Numbers ДВ's count of §§ passes over, or has twice. A count begins at § 1 and goes on, and
    may begin again (a law and the act it approves). Of an issue read from its PDF only the §§ on
    our act may be cut: its first number is then not 1, and the caller says the list is a part."""
    out = []
    last = 0
    for p in found:
        n, letter = p.number
        if n == last and letter:
            continue
        if n == 1:
            last = 1
            continue
        if n != last + 1:
            out.append(f"{p.label} after § {last}")
        last = n
    return out
