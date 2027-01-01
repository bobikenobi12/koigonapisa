# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""What an amending instruction orders and no operation read from it holds.

„В ал. 1 след думата „складодържатели“ се поставя запетая и се заличава „и“, а след думата „лица“
се добавя „…““ (ДВ бр. 8/2007, § 50 on ППЗАДС чл. 73) was read as one insertion of a comma; the
insertion was applied, the step was logged as applied, and nothing said that two orders of three
were dropped. :func:`unheld` compares the words of an instruction with its operations, whatever
rule read them: every quoted passage, every sign named by a word and every verb that orders
something has to be in an operation that does the like. It reads nothing itself and repairs
nothing; what it reports is a step partly read.
"""

from __future__ import annotations

import hashlib
import re
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from difflib import SequenceMatcher
from functools import cached_property
from typing import Any

from murtvi.parse.amending import _close_nested

Op = Mapping[str, Any]

#: signs ДВ names by word, and the characters an operation has for them
_SIGNS: tuple[tuple[str, str], ...] = (
    (r"точка(?:та)?\s+и\s+запетая(?:та)?", ";"),
    (r"запетая(?:та)?|запетаи(?:те)?", ","),
    (r"тире(?:то|та|тата)?", "-–—‑"),
    (r"(?:наклонена(?:та)?|дясна|лява)\s+черта(?:та)?", "/"),
    (r"двоеточие(?:то)?", ":"),
    (r"скоби?(?:те|та)?", "()"),
    (r"съюз(?:ът|а)?\s+(?:и|или)(?=\s)", "и"),
)
_SIGN = "|".join(f"(?P<s{i}>(?<!\\w)(?:{p})(?!\\w))" for i, (p, _) in enumerate(_SIGNS))

#: verb: the kinds of operation that carry it out
_VERBS: tuple[tuple[str, str, frozenset[str]], ...] = (
    (
        "delete",
        r"заличават?|зачеркват?|отпадат?|изключват?",
        frozenset({"delete-words", "replace-words", "repeal", "replace"}),
    ),
    ("repeal", r"отменят?", frozenset({"repeal", "delete-words", "replace-words"})),
    (
        "add",
        r"добавят?|поставят?|прибавят?",
        frozenset(
            {"insert-words", "append-words", "prepend-words", "insert", "replace-words", "replace"}
        ),
    ),
    (
        "new",
        r"създават?",
        frozenset({"insert", "append-words", "insert-words", "prepend-words", "replace"}),
    ),
    (
        "change",
        r"заменят?",
        frozenset({"replace-words", "replace", "renumber", "insert-words", "delete-words"}),
    ),
    ("whole", r"изменят?", frozenset({"replace", "replace-words", "set-heading"})),
    ("move", r"става(?:т)?", frozenset({"renumber", "replace-words", "replace"})),
)
_VERB = "|".join(f"(?P<{k}>(?<!\\w)(?:{p})(?!\\w))" for k, p, _ in _VERBS)
_KINDS = {k: v for k, _, v in _VERBS}
_TOKEN_RE = re.compile(
    rf"(?P<quote>\x01(?P<n>\d+)\x02)|{_SIGN}|(?P<se>(?<!\w)(?:се|да)\s+)?(?:{_VERB})", re.I
)

#: before a quote or a sign that only says where: „след думите „…““, „между числото „4“ и „5““
_PLACE_RE = re.compile(
    r"(?:след|преди|пред|между|зад)\s+(?:(?!се\s)[а-я-]+\s+){0,3}(?:\x01\d+\x02\s*(?:,|и|или)\s*(?:пред\s+|след\s+)?"
    r"(?:дум\w+\s+)?)*$",
    re.I,
)
#: before a quote that names something instead of giving words: a letter, a chapter's title, a row
_NAMES_RE = re.compile(
    r"(?:\b(?:под)?букв[аи](?:\s*\x01\d+\x02\s*(?:,|и|или|-|–))*|\b(?:под)?б\.(?:\s*\x01\d+\x02\s*(?:,|и|или|-|–))*"
    r"|\b(?:глава|част|дял|раздел(?:а|ът)?)(?:\s+(?!се\s|дум)[\w-]+){0,5}|\bфонд|\bред(?:а|ът|ове)?|\bграфа(?:та)?"
    r"|\bколон\w+(?:\s+\d+)?|\bпозиция(?:та)?|(?<!\w)(?:чл\.|ал\.|т\.|§|член|алинея|точка|подточка|Параграф)\s*(?:\d+[а-я]*|[IVX]+\.?)"
    r"|\bприложени\w+(?:\s+№\s*\S+)?|\bтаблица\w*(?:\s+№?\s*\S+)?|\bопределени\w+(?:\s+(?:за|на))?|\bпонятие\w*"
    r"|\bЗакон\w*(?:\s+за)?|\bНаредба\w*|\bфайл\w*|\bпол\w+|\bклетк\w+(?:\s+№\s*\d+)?|\bсек(?:ци|тор)\w*|\bпореден\s+№\s*\d+|\bскоби|\bподразделени\w+"
    r"|\bизречението|\bв\s+(?:текста|израза)|(?:^|\s)в(?:ъв)?|(?:^|\s)в(?:ъв)?\s+\x01\d+\x02)\s*$",
    re.I,
)
_WITH_RE = re.compile(
    r"(?<!\w)с(?:ъс)?\s+(?:(?:нов\w*\s+)?(?:дум\w+|числ\w+|цифр\w+|текст\w*|израз\w*|абревиатур\w+|"
    r"съкращени\w+|съюз\w*|предлог\w*|буква\w*|знак\w*|индекс\w*)\s+)?(?:\x01\d+\x02\s*(?:,|и|или|,\s*съответно)\s*)*$",
    re.I,
)
_CLAUSE_RE = re.compile(r"[;]|,\s*(?:а|като|както)\s|\.\s+[А-Я]", re.I)
_LATIN = str.maketrans("abcehkmoptxyABCEHKMOPTXY", "авсенкмортхуАВСЕНКМОРТХУ")


def bare(text: str) -> str:
    """The letters and digits of ``text`` alone, Latin look-alikes as Cyrillic."""
    return re.sub(r"[\W_]+", "", text.translate(_LATIN)).lower()


def _masked(raw: str) -> tuple[str, list[str]]:
    """The instruction with each outermost quote put as a mark, and the quotes."""
    # "се добавя “, както и …“" (ДВ бр. 8/2007): an opening quote printed as a closing one
    raw = re.sub(r"(?<=\s)[“”\"](?=[^\s“”\"][^„“”\"]*[“”\"])", "„", raw).replace("”", "“")
    raw = _close_nested(raw)
    out: list[str] = []
    quotes: list[str] = []
    depth, at = 0, 0
    short = raw.count("„") > raw.count("“")
    for i, ch in enumerate(raw):
        if ch == "„":
            if depth == 0:
                at = i + 1
            depth += 1
        elif ch == "“" and depth:
            depth -= 1
            # "думите „А „Б“, „В „Б“ и „Г“ се заменят": the outer quote of the first left open
            # "думите „фонд „А“ се заменят с …" likewise: an order never stands inside a quote
            if (
                depth == 1
                and short
                and re.match(
                    r"\s*(?:,|и|или)\s+(?:дум\w+\s+)?„|,?\s+се\s+(?:замен|заличав)", raw[i + 1 :]
                )
            ):
                depth = 0
            if depth == 0:
                out.append(f"\x01{len(quotes)}\x02")
                quotes.append(raw[at:i])
        elif depth == 0:
            out.append(ch)
    if depth:
        out.append(f"\x01{len(quotes)}\x02")
        quotes.append(raw[at:])
    return "".join(out), quotes


@dataclass(frozen=True)
class _Part:
    role: str  # "old", "new", "place" or "any"
    text: str
    sign: str = ""
    after: bool = False  # a sign put after the words of the clause, not before them


def _verb_of(m: re.Match[str]) -> str | None:
    return next((k for k in _KINDS if m[k]), None)


_ROLE = {"delete": "old", "repeal": "old", "change": "old", "add": "new"}


def _parts(raw: str) -> tuple[list[_Part], list[str]]:
    text, quotes = _masked(raw)
    toks = list(_TOKEN_RE.finditer(text))
    parts: list[_Part] = []
    verbs: list[str] = []
    for j, m in enumerate(toks):
        if (v := _verb_of(m)) is not None:
            # sentences are not numbered in the act: „досегашното изречение второ става трето“
            # orders nothing
            if (m["se"] and v != "move") or (
                v == "move"
                and not re.search(r"изречени[ея](?:\s+[а-я]+|,)*\s*$", text[: m.start()])
            ):
                verbs.append(v)
            continue
        before = text[max(0, m.start() - 90) : m.start()]
        sign = next((s for i, (_, s) in enumerate(_SIGNS) if m[f"s{i}"]), "")
        what = quotes[int(m["n"])] if m["quote"] else m[0]
        # „Закона за Държавна агенция „Национална сигурност“ (ДВ, бр. 109 от 2007 г.)“
        if m["quote"] and (
            _PART_TITLE_RE.match(what)
            or _NAMES_RE.search(before)
            or re.match(r"\s*(?:\((?:обн|ДВ)|,\s*(?:приет|издаден))", text[m.end() :])
        ):
            continue
        if _PLACE_RE.search(before) or (sign and re.search(r"(?:^|\s)в(?:ъв)?\s+$", before)):
            role = "place"
        elif _WITH_RE.search(before) and not (
            sign and re.search(r"\x02\s*(?:,|и|или)\s+$", before)
        ):
            role = "new"
        else:
            role = "any"
            # the verb after it in its own clause, else the verb right before it
            for x in toks[j + 1 :]:
                gap = text[m.end() : x.start()]
                if _CLAUSE_RE.search(gap) or (not sign and re.search(r"(?<!\w)след\s", gap)):
                    break
                if (v := _verb_of(x)) is not None:
                    role = _ROLE.get(v, "any")
                    break
            for x in reversed(toks[:j]):
                gap = text[x.end() : m.start()]
                if re.search(r";|,\s*а\s|(?<!\w)след\s", gap):
                    break
                if (v := _verb_of(x)) is not None:
                    short = re.fullmatch(r"\s*(?::\s*)?(?:\w+\s+){0,2}", gap)
                    if v == "add" and (short or role == "any"):
                        role = "new"
                    elif v == "delete" and short:
                        role = "old"
                    break
        # "се добавя „А“ и се поставя запетая": after А;
        # "се поставя запетая и се добавя „А“": before it
        after = bool(
            sign and re.search(r"\x02\s*,?\s*(?:и\s+)?(?:след\s+т\w+\s+)?се\s+поставя\s+$", before)
        ) and not re.match(r"\s*(?:и\s+)?(?:се\s+добавя\w*\s+)?(?:\w+\s+)?\x01", text[m.end() :])
        parts.append(_Part(role, what, sign, after))
    return parts, verbs


_FIELDS = {
    "old": ("old", "anchor", "note"),
    "new": ("new", "payload"),
    "any": ("old", "new", "anchor", "note", "payload", "row"),
}


def _values(ops: Iterable[Op], fields: Sequence[str]) -> list[str]:
    out = []
    for o in ops:
        for f in fields:
            v = o.get(f)
            if isinstance(v, str):
                out.append(v)
            elif isinstance(v, (list, tuple)):
                out.append("\n".join(str(x) for x in v))
    return out


@dataclass(frozen=True)
class Texts:
    """What the units of a step said before it and after it: a pair for each unit written anew by
    its issue on its day. ``before`` is empty for a unit that was not there."""

    pairs: tuple[tuple[str, str], ...] = ()
    #: a unit whose words of that day the export does not keep (a chapter's title changed again)
    unseen: bool = False
    #: another step changed words of the units by the same day: a new text of ДВ need not be whole
    edited: bool = False

    @cached_property
    def now(self) -> str:
        return bare("\n".join(new for _, new in self.pairs))

    def moved(self, signs: str, *, put: bool) -> bool:
        """One of the signs was put in (or struck out) in some unit."""
        for old, new in self.pairs:
            if len(old) + len(new) > 20000:
                return True  # a table: not compared sign by sign
            a, b = (_TEXT_TOKEN_RE.findall(x) for x in (old, new))
            for tag, i1, i2, j1, j2 in SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
                if tag != "equal" and any(t in signs for t in (b[j1:j2] if put else a[i1:i2])):
                    return True
        return False

    def signed(self, p: _Part, ops: Sequence[Op]) -> bool:
        """The sign was put beside the new words of an operation, or is gone from beside the
        words it struck out or replaced. Where neither can be found in the texts, any sign of
        the kind put in or struck out will do."""
        signs, role = p.sign, p.role
        seen = []
        for op in ops:
            new, old, anchor = (str(op.get(k) or "").strip(" ,;") for k in ("new", "old", "anchor"))
            for was, now in self.pairs:
                if role == "new" and new and new in now:
                    seen.append(
                        any(
                            (
                                now[m.end() :].lstrip()[:1]
                                if p.after
                                else now[: m.start()].rstrip()[-1:]
                            )
                            in [*signs]
                            for m in re.finditer(re.escape(new), now)
                        )
                        or (
                            anchor != ""
                            and re.search(re.escape(anchor) + rf"[“\s]*[{re.escape(signs)}]", now)
                            is not None
                        )
                    )
                if (
                    role in ("old", "any")
                    and old
                    and op["kind"] in ("delete-words", "replace-words")
                ):
                    for m in re.finditer(re.escape(old), was):
                        left = was[: m.start()].rstrip(" " + signs)[-20:]
                        right = was[m.end() :].lstrip(" " + signs)[:12]
                        i = now.find(left)
                        j = now.find(right, i + len(left)) if i >= 0 else -1
                        if len(left) < 8 or j < 0:
                            continue
                        a, b = was[m.start() - 3 : m.start()], was[m.end() : m.end() + 2]
                        n = sum(x.count(c) for x in (a, b) for c in signs)
                        seen.append(sum(now[i + len(left) : j].count(c) for c in signs) < max(n, 1))
        return (
            any(seen)
            if seen
            else any(
                self.moved(signs, put=put)
                for put in (True, False)
                if role == "any" or put == (role == "new")
            )
        )

    def holds(self, words: str) -> bool:
        """The words are in the new text, their numbers („Чл. 5. (1)“, „2.“, „а)“), which the
        act keeps apart from the text, aside."""
        if self.unseen:
            return True
        got = self.now
        all_of_it = bare(words)
        # its number in a form no rule reads („Чл. 143 п1.“, „1 актуално състояние“)
        if all_of_it in got or (len(all_of_it) > 30 and all_of_it[12:] in got):
            return True
        return all(bare(x) in got for x in _NUMBER_RE.split(words))

    def lost(self, want: str) -> bool:
        return any(
            want in (b := bare(old)) and bare(new).count(want) < b.count(want)
            for old, new in self.pairs
        )


_NUMBER_RE = re.compile(
    r"(?:(?<!\S)|(?<=[„“.]))(?:(?:Чл|Член)\.?\s*\d+[а-я]*\d*\.|§\s*\d+[а-я]*\.|\(\d+[а-я]*\)|\d+[а-я]*\.|[а-я]{1,3}\)|[-–—*])(?=\s|$|[„(А-Яа-яA-Za-z])"
)
_TEXT_TOKEN_RE = re.compile(r"\w+|[^\w\s]")


#: „Раздел II“, „Допълнителна разпоредба“: the title of a part of the act, which the export keeps
#: as it is today only
_PART_TITLE_RE = re.compile(
    r"[„“\s]*(?:(?:под)?раздел|глава|част|дял|приложение)\s|.*разпоредб[аи][.“\s]*$|[„“\s]*изменени[ея]\s.*закони[.“\s]*$",
    re.I | re.S,
)


#: „А „Б“ и „В „Г““: ДВ leaves out the closing quote of the first
_TWO_RE = re.compile(r"“,?\s*(?:и|или|,)\s+(?:дум\w+\s+)?„")


def _held(p: _Part, ops: Sequence[Op], texts: Texts | None) -> bool:
    vals = _values(ops, _FIELDS[p.role])
    if p.sign == ";" and p.role == "old" and _ends_anew(ops):
        return True
    if p.sign and p.sign != "и":
        if any(c in v for v in vals for c in p.sign):
            return True
        # the engine takes signs beside the words from the instruction itself („… и запетаята
        # след тях се заличават“): only the text shows whether it did
        return texts is None or not texts.pairs or texts.signed(p, ops)
    two = _TWO_RE.split(p.text)
    if len(two) > 1 and all(_held(_Part(p.role, x), ops, texts) for x in two):
        return True
    want = bare(p.text)
    if not want:
        return not p.text.strip() or any(p.text.strip() in v for v in vals)
    if len(want) <= 2 and " " not in p.text.strip():
        # a word of a letter or two is in every sentence: it stands alone, or at an end of
        # what the operation holds
        ends = [
            bare(w)
            for v in vals
            if (ws := v.split())
            for w in (ws[0], ws[-1], *(ws if len(ws) < 5 else ()))
        ]
        return want in ends
    got = [bare(v) for v in vals]
    if any(want in g for g in got):
        return True
    if texts is not None and (texts.holds(p.text) if p.role != "old" else texts.lost(want)):
        return True
    # words the instruction misquotes, given by a reader as the act has them
    return any(
        len(g) > 3
        and (
            (g in want and len(g) * 3 > len(want) * 2)
            or (
                len(g) < 2 * len(want) < 4 * len(g)
                and len(want) < 2000
                and SequenceMatcher(None, want, g, autojunk=False).ratio() > 0.75
            )
        )
        for g in got
    )


#: „Първият абзац след буква „д“ се изменя така“ (ДВ бр. 92/2017, § 150, КСО § 1): only that
#: paragraph; the operation has to say so too
_PART_ORDER_RE = re.compile(
    r"(?<!\w)(?:абзац\w*|текст(?:ът|а)\s+(?=преди|след|на\s)|изречени[ея]|тире(?:то)?|алинея\s+без\s+номер)(?!\w)"
    r"(?:(?!се\s|\sв\s)[^;:\x01])*?(?:\x01\d+\x02[^;:\x01]*?)?се\s+(?:изменят?|отменят?)(?!\w)",
    re.I,
)


def _whole_words(op: Op) -> bool:
    return op["kind"] in ("insert", "replace") and bool(op.get("payload"))


def lost_text(ops: Sequence[Op], texts: Texts) -> list[str]:
    """New text ДВ gives under the instruction that no unit has: a wording cut at a quote inside
    it (ДВ бр. 25/2019, § 22 on ППЗАДС чл. 76, ал. 2), a point that found no place."""
    if not texts.pairs or texts.edited:
        return []
    out = []
    for o in ops:
        for line in o["payload"] if _whole_words(o) else ():
            # a line with no number and no end is a title, which the export keeps as today's only
            if (
                _PART_TITLE_RE.match(line)
                or re.match(r"[„“\s]*[IVXІХ]+\.\s.{0,80}:?\W*$", line)
                or (not _NUMBER_RE.match(line) and not re.search(r"[.;:,]\W*$", line))
            ):
                continue
            if len(bare(line)) > 5 and not texts.holds(line):
                out.append(f"new text „{line[:90]}“")
    return out


def _ends_anew(ops: Sequence[Op]) -> bool:
    """Words added at the end with the mark that takes the place of the final one before them."""
    return any(
        o["kind"] == "append-words" and re.match(r"[,;:.]", str(o.get("new") or "")) for o in ops
    )


def unheld(raw: str, ops: Sequence[Op], texts: Texts | None = None) -> list[str]:
    """What ``raw`` orders and none of ``ops`` holds; empty when all of it was read. With the
    ``texts`` of the units, what the text of the act shows as done is not reported."""
    if any(
        o["kind"] in ("unparsed", "ks-void", "provision", "revive") or o.get("note") == "ks-voided"
        for o in ops
    ):
        return []
    parts, verbs = _parts(raw)
    out: list[str] = []
    for k, p in enumerate(parts):
        if p.role != "place" and not _held(p, ops, texts):
            # the words replaced given by a reader as the act has them, the new ones as printed
            nxt = parts[k + 1] if k + 1 < len(parts) else None
            if (
                p.role == "old"
                and nxt is not None
                and nxt.role == "new"
                and any(
                    o["kind"] == "replace-words" and bare(str(o.get("new"))) == bare(nxt.text)
                    for o in ops
                )
            ):
                continue
            out.append(f"{'sign' if p.sign else 'words'} ({p.role}) „{p.text[:90]}“")
    if (m := _PART_ORDER_RE.search(_masked(raw)[0])) and all(
        o["kind"] in ("replace", "repeal", "insert", "renumber")
        and not (o.get("sentence") or o.get("note"))
        for o in ops
    ):
        out.append(f"only a part of the unit: „{m[0][:60]}“")
    kinds = [o["kind"] for o in ops]
    if _ends_anew(ops):
        # "накрая точката се заменя със запетая и се добавя „…“": one addition, „, …“
        kinds.append("replace-words")
    for v in dict.fromkeys(verbs):
        if any(k in _KINDS[v] for k in kinds) or (v == "add" and any(o.get("new") for o in ops)):
            continue
        if v == "whole" and any(o.get("note") == "zone" for o in ops):
            continue
        out.append(f"verb: {v}")
    if verbs.count("repeal") > sum(k in _KINDS["repeal"] for k in kinds):
        out.append("verb: repeal, more than once")
    return list(dict.fromkeys(out))


def _under(units: Mapping[str, Any]) -> dict[str, list[str]]:
    out: dict[str, list[str]] = defaultdict(list)
    for slug in units:
        parts = slug.split("/")
        for i in range(1, len(parts) + 1):
            out["/".join(parts[:i])].append(slug)
    return out


_TITLE_RE = re.compile(r"\b(?:заглави|наименовани)", re.I)
_ISSUE_RE = re.compile(r"бр\. (\d+)/(\d+)")


def _slugs(op: Op) -> set[str]:
    return {t["slug"] for t in [*(op.get("targets") or []), *(op.get("to") or [])]}


def _words_of(unit: Mapping[str, Any], version: Mapping[str, Any]) -> str:
    title = version.get("heading") or unit.get("heading") or ""
    return f"{title}\n{version.get('text') or ''}"


def _texts(
    steps: Sequence[Mapping[str, Any]],
    units: Mapping[str, Any],
    under: Mapping[str, list[str]],
    by_unit: Mapping[str, list[Mapping[str, Any]]],
) -> Texts:
    """The words of the units the steps name or touched, before their day and from it."""
    seen: dict[tuple[str, str, int], tuple[str, str]] = {}
    unseen = edited = False
    mine = {id(s) for s in steps}
    for s in steps:
        issue = _ISSUE_RE.match(s["dv"])
        no = (int(issue[1]), int(issue[2])) if issue else None
        titled = _TITLE_RE.search(s["op"].get("raw") or "") is not None
        if not s["op"].get("targets") and s["op"]["kind"] == "replace":
            unseen = True  # the act's own title
        for top in {*s["touched"], *_slugs(s["op"])}:
            for slug in under.get(top, ()):
                u = units[slug]
                for run in ("versions", "parallel"):
                    vs = u.get(run) or []
                    for i, v in enumerate(vs):
                        dv = v["cause"].get("dv") or {}
                        if (
                            v["span"]["from"] == s["inForce"]
                            or (dv.get("number"), dv.get("year")) == no
                        ):
                            seen[slug, run, i] = (
                                _words_of(u, vs[i - 1]) if i else "",
                                _words_of(u, v),
                            )
            # the export keeps today's title of an article or a chapter only
            if top in units and (titled or not any(v.get("text") for v in units[top]["versions"])):
                seen[top, "title", 0] = ("", units[top].get("heading") or "")
                if any(
                    x["inForce"] >= s["inForce"]
                    and id(x) not in mine
                    and x["op"]["kind"] in _WRITES
                    and (
                        x["op"].get("heading")
                        or x["op"]["kind"] in ("replace", "insert", "repeal")
                        or not any(v.get("text") for v in units[top]["versions"])
                    )
                    for x in by_unit[top]
                ):
                    unseen = True
            # another law wrote the unit whole on the same day: its words are the ones kept
            ups = ["/".join(top.split("/")[:i]) for i in range(1, top.count("/") + 2)]
            if not unseen and any(
                x["source"] != s["source"]
                and x["inForce"] == s["inForce"]
                and x["ok"]
                and x["op"]["kind"] in ("replace", "repeal")
                for a in ups
                for x in by_unit[a]
            ):
                unseen = True
    if any(_whole_words(s["op"]) for s in steps):
        for slug in {
            x
            for s in steps
            for top in s["touched"]
            for x in (*under.get(top, ()), top.rpartition("/")[0])
        }:
            edited = edited or any(
                id(x) not in mine
                and x["ok"]
                and x["op"]["kind"] in _WRITES
                and (
                    x["inForce"] == s["inForce"]
                    or (x["inForce"] < s["inForce"] and _later(x["dv"], s["dv"]))
                )
                for s in steps
                for x in by_unit.get(slug, ())
            )
    return Texts(tuple(seen.values()), unseen, edited)


def _later(dv: str, than: str) -> bool:
    a, b = _ISSUE_RE.match(dv), _ISSUE_RE.match(than)
    if a is None or b is None:
        return False
    return (int(a[2]), int(a[1])) > (int(b[2]), int(b[1]))


_WRITES = {
    "replace",
    "insert",
    "repeal",
    "replace-words",
    "insert-words",
    "append-words",
    "delete-words",
    "prepend-words",
}


@dataclass(frozen=True)
class Partly:
    """An instruction read in part: its steps in the log and what none of them holds."""

    key: str
    steps: list[Mapping[str, Any]]
    lost: list[str]


def partly_read(
    log: Sequence[Mapping[str, Any]], units: Mapping[str, Any], day: str | None = None
) -> list[Partly]:
    """The instructions of an act's log of which some part was applied and some part is in no
    step. ``units`` are the act's units by slug, as exported. An instruction none of whose steps
    was applied is open already, and whole. An export has the one heading of its ``day``, so an
    instruction on a heading alone that takes effect later is looked at when that day comes
    (ДВ бр. 27/2026, § 154, т. 1, КСО чл. 272, from 1.01.2027)."""
    groups: dict[tuple[str, str, str], list[Mapping[str, Any]]] = defaultdict(list)
    by_unit: dict[str, list[Mapping[str, Any]]] = defaultdict(list)
    for s in log:
        groups[
            s["source"], s["op"].get("unit") or s["instruction"], s["op"].get("raw") or ""
        ].append(s)
        for slug in {*s["touched"], *_slugs(s["op"])}:
            by_unit[slug].append(s)
    under = _under(units)
    out = []
    for (_, unit, raw), steps in groups.items():
        if not any(s["ok"] for s in steps):
            continue
        if day and all(s["op"].get("heading") and s["inForce"] > day for s in steps):
            continue
        ops = [s["op"] for s in steps]
        texts = _texts(steps, units, under, by_unit)
        lost = [*unheld(raw, ops, texts), *lost_text([s["op"] for s in steps if s["ok"]], texts)]
        if lost:
            key = hashlib.sha256(f"{steps[0]['dv']}|{unit}|{raw}".encode()).hexdigest()[:10]
            out.append(Partly(key, steps, lost))
    return out
