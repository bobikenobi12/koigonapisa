# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""In-force resolution and per-unit version history.

Entry into force (ЗНА чл. 40, ал. 1): an act takes effect three days after its
promulgation in Държавен вестник unless it says otherwise. Overrides are read
from the amending act's own § clauses ("Законът влиза в сила от деня на
обнародването", "§ 9 … от 1 март 2024 г.", "три месеца след обнародването").
A clause naming §§ applies to those §§; one without targets to the whole act.

Every amending § becomes a *group* dated by its entry into force. Groups are
applied in date order (ties: promulgation, then document order). After each date
the state is snapshotted. Versions are the runs of identical snapshots per unit
path. A unit that appears at an in-force date later than the promulgation of the
§ that created it is ``pending`` in between.
"""

from __future__ import annotations

import calendar
import copy as _copy
import datetime as dt
import re
from collections.abc import Iterable
from dataclasses import dataclass, field, replace
from itertools import pairwise

from murtvi.amend.engine import ActState, Change, Node, Step, apply_group
from murtvi.amend.instructions import Located
from murtvi.legal.paths import path_slug
from murtvi.model import DvIssue, Path
from murtvi.parse.amending import AmendOp

DEFAULT_DAYS = 3  # ЗНА чл. 40, ал. 1


@dataclass(frozen=True)
class Source:
    """One ДВ material that contributes to the act's history."""

    id: str  # stable slug of the source act, e.g. "zid-zzlpspoin-2023-88"
    title: str
    short: str
    dv: DvIssue
    url: str
    sha256: str
    id_mat: int
    #: An official consolidated text (not ДВ) used as the starting state; see parse.seed.
    seed: bool = False
    #: A Constitutional Court ruling (parse.ks), not an amending act.
    ks: bool = False

    @property
    def promulgated(self) -> str:
        return self.dv.date


def add_months(d: dt.date, months: int) -> dt.date:
    y, m = divmod(d.month - 1 + months, 12)
    year, month = d.year + y, m + 1
    return dt.date(year, month, min(d.day, calendar.monthrange(year, month)[1]))


def in_force_date(promulgated: str, rule: str | None, iso: str | None) -> tuple[str, str]:
    """(ISO date, rule label) for one in-force clause.

    "N дни/месеца след обнародването": the act takes effect the day after the term ends.
    A term in days runs from the day after the issue date (ЗЗД чл. 60, ал. 1): ДВ бр.
    27/27.03.2018 (+3 дни) → 31.03.2018. A term in months ends on the date of the last month
    that corresponds to the issue date (ЗЗД чл. 60, ал. 2): ДВ бр. 32/26.04.2022 (+3 месеца)
    ends 26.07.2022, in force 27.07.2022; ДВ бр. 11/02.02.2023 → 03.05.2023.
    """
    p = dt.date.fromisoformat(promulgated)
    start = p + dt.timedelta(days=1)
    if rule == "date" and iso:
        return iso, f"от {iso}"
    if rule == "promulgation":
        return p.isoformat(), "от деня на обнародването"
    if rule == "month after promulgation":
        # "от 1-во число на месеца, следващ месеца на обнародването му" (ДВ бр. 9/2024, § 68)
        return add_months(p.replace(day=1), 1).isoformat(), "от първо число на следващия месец"
    if rule and rule.startswith("promulgation+"):
        k, *more = rule.removeprefix("promulgation+").split("+")
        if more:
            # "14d+12m": 12 months from the day the law is in force (ДВ бр. 32/2026, § 10)
            day, first = in_force_date(promulgated, f"promulgation+{k}", None)
            n, unit = int(more[0][:-1]), more[0][-1]
            end = add_months(dt.date.fromisoformat(day), n if unit == "m" else 12 * n)
            word = "месеца" if unit == "m" else "години"
            return end.isoformat(), f"{n} {word} след влизането в сила ({first})"
        n, unit = int(k[:-1]), k[-1]
        if unit == "d":
            end = start + dt.timedelta(days=n - 1)
            word = "дни"
        else:
            end = add_months(p, n if unit == "m" else 12 * n)  # ЗЗД чл. 60, ал. 2
            word = "месеца" if unit == "m" else "години"
        return (end + dt.timedelta(days=1)).isoformat(), f"{n} {word} след обнародването"
    end = start + dt.timedelta(days=DEFAULT_DAYS - 1)
    return (end + dt.timedelta(days=1)).isoformat(), "ЗНА чл. 40, ал. 1: три дни след обнародването"


def ruling_day(promulgated: str) -> str:
    """The day a ruling of the Constitutional Court takes effect: three days after its
    promulgation (Конституция, чл. 151, ал. 2), counted as for a law."""
    return in_force_date(promulgated, None, None)[0]


def _covers(target: Path, path: Path) -> int:
    """Length of ``target`` if it names ``path`` or an ancestor of it, else 0. Zones are
    ignored: an in-force clause writes "параграф 34", the instruction sits in the ПЗР."""
    if not target or len(target) > len(path):
        return 0
    for k, (a, b) in enumerate(zip(target, path, strict=False)):
        if k and path[k - 1].t == b.t == a.t == "letter" and a.s == a.n == b.n and not b.s:
            # подбуква „аа“ of a clause (ДВ бр. 37/2019, § 64, ЗВПКИИП): an instruction's own
            # path has it as a letter inside its буква
            continue
        if (a.t, a.n, a.s) != (b.t, b.n, b.s):
            return 0
    return len(target)


def resolve_in_force(promulgated: str, clauses: Iterable[AmendOp], top: Path) -> tuple[str, str]:
    """In-force date of the amending instruction at ``top`` (a § or a point in it).

    The clause naming the most specific enclosing unit wins ("параграф 34, т. 8 …" over
    "параграф 34 …"); then the act-wide clause ("Законът влиза в сила от …", the first
    clause without targets); then the ЗНА default."""
    whole: tuple[str, str] | None = None
    best: tuple[int, tuple[str, str]] | None = None
    for c in clauses:
        if not c.targets:
            if whole is None:
                whole = in_force_date(promulgated, c.in_force_rule, c.in_force)
            continue
        k = max((_covers(t, top) for t in c.targets), default=0)
        if k and (best is None or k > best[0]):
            best = (k, in_force_date(promulgated, c.in_force_rule, c.in_force))
    if best is not None:
        return best[1]
    return whole or in_force_date(promulgated, None, None)


@dataclass
class Group:
    source: Source
    top: Path
    top_label: str
    ops: list[Located]
    in_force: str
    rule: str
    order: int
    #: the day of its own act, when the change waits for the unit it is made in
    #: (``export.build.defer_to_pending``)
    own_day: str | None = None


@dataclass
class Snap:
    node: Node

    def key(self) -> tuple[object, ...]:
        n = self.node
        return (n.status, n.text, n.heading, n.lineage, n.consolidation, n.change, n.enactment)


@dataclass
class VersionRec:
    start: str
    stop: str | None
    status: str  # live | repealed | pending
    node: Node
    published: str
    source: Source
    #: the record of the act that created the unit, when another changed it the same day
    pending_from: VersionRec | None = None


@dataclass
class History:
    sources: dict[str, Source]
    steps: list[tuple[Group, Step]] = field(default_factory=list)
    versions: dict[str, list[VersionRec]] = field(default_factory=dict)
    #: A second unit under a slug while a numbering clash in ДВ lasts (``engine.Held``): two
    #: laws gave the number to units of their own, and the act has both
    parallel: dict[str, list[VersionRec]] = field(default_factory=dict)
    final: ActState | None = None
    groups: list[Group] = field(default_factory=list)
    base_in_force: str = ""
    #: units the base puts in force later than itself, and the day (``run``'s base_later)
    base_later: dict[str, str] = field(default_factory=dict)
    #: units the base puts in force before the rest of it, and the day (``run``'s base_earlier)
    base_earlier: dict[str, str] = field(default_factory=dict)


def build_groups(
    source: Source, located: list[Located], clauses: list[AmendOp], order0: int
) -> list[Group]:
    groups: dict[tuple[str, str], Group] = {}
    for i, loc in enumerate(located):
        top = loc.top.path
        date, rule = loc.in_force or resolve_in_force(
            source.promulgated, clauses, loc.instruction.path
        )
        key = (loc.top.label, date)
        if key not in groups:
            groups[key] = Group(source, top, loc.top.label, [], date, rule, order0 + i)
        groups[key].ops.append(loc)
    return list(groups.values())


#: whole units: a § of the act too ("§ 36. … се създават нови параграфи 8 … 15 … § 37.
#: Параграф 8 … става § 16.", ДВ бр. 28/1992, ЗСПЗЗ)
_WHOLE = ("art", "sec", "chapter", "part", "division", "section", "annex")


def _headings_only(g: Group) -> bool:
    """The § edits headings only (a раздел's title): it moves nothing and names no article."""
    return bool(g.ops) and all(
        loc.op.kind not in ("renumber", "insert")
        and loc.op.targets
        and all(t and t[-1].t in ("part", "division", "chapter", "section")
                               for t in loc.op.targets)
        for loc in g.ops
    )  # fmt: skip


def _repeals_articles(g: Group) -> bool:
    """The § repeals whole articles only ("§ 32. Членове 39 и 40 се отменят.", ДВ бр. 33/2000,
    ЗТТИ, between §§ that move the articles after them)."""
    return bool(g.ops) and all(
        loc.op.kind == "repeal" and loc.op.targets
        and all(len(t) == 1 and t[0].t == "art" for t in loc.op.targets)
        for loc in g.ops
    )  # fmt: skip


def _moves_articles(g: Group, *, some: bool = False) -> bool:
    """The § only creates or renumbers whole articles or chapters (``some``: it renumbers
    one, and may then amend it: "Досегашният чл. 148б става чл. 148в и в него …"; or it
    repeals the old units by their old numbers: "Досегашната глава осемнадесета … с чл.
    152 – 159 се отменя", ДВ бр. 105/2014, § 18, after § 17 created the new one)."""

    def whole(loc: Located) -> bool:
        # "В част трета се създава нов дял втори с нови чл. 194 – 262" (ДВ бр. 109/2013, §
        # 57, ЗДКИСДПКИ, before § 58 moves the old дял втори): a дял is (част, дял)
        return all(t and all(s.t in _WHOLE for s in t) for t in loc.op.targets)

    if some:
        return any(
            (loc.op.kind == "renumber" and whole(loc))
            or (loc.op.kind == "repeal" and "досегашн" in loc.op.raw.lower() and whole(loc))
            for loc in g.ops
        )
    return bool(g.ops) and all(
        loc.op.kind in ("insert", "renumber") and not loc.op.sentence and whole(loc)
        for loc in g.ops
    )


def _secs(g: Group) -> set[tuple[int, int, str | None]]:
    """The act's §§ a group creates or renumbers, by number and zone."""
    return {
        (t[0].n, t[0].s, t[0].zone)
        for loc in g.ops
        if loc.op.kind in ("insert", "renumber")
        for t in [*loc.op.targets, *loc.op.to]
        if len(t) == 1 and t[0].t == "sec"
    }


def _secs_meet(run_: list[Group], nx: Group) -> bool:
    """A § of the act joins a cascade only where the §§ meet: the later § moves a § the
    earlier ones create (ДВ бр. 28/1992, § 36 new ПЗР § 8, § 37 „Параграф 8 … става § 16“);
    not a new ДР § 1 beside the renamed zone's own § 1 (бр. 33/2000, §§ 40 – 41, ЗТТИ)."""
    later = _secs(nx)
    earlier = set().union(*(_secs(g) for g in run_))
    if not later and not earlier:
        return True
    return bool(later & earlier)


def _moves_headings(g: Group) -> bool:
    """The § creates or renumbers a глава, раздел, дял or част."""
    return any(
        loc.op.kind in ("insert", "renumber")
        and any(t and t[-1].t in ("chapter", "part", "division", "section") for t in loc.op.targets)
        for loc in g.ops
    )


def _defer_held_slots(ordered: list[Group]) -> dict[int, str]:
    """ "3. Създава се нова ал. 4 … 4. Досегашните ал. 4 и 5 стават съответно ал. 5 и 6.
    5. Досегашната ал. 6 става ал. 7 …" (ДВ бр. 67/2026, § 46, ЗКИ чл. 73), where § 103 puts
    т. 3 and 5 in force on 11.01.2027 and т. 4 on promulgation: ал. 6 is not free before т. 5
    moves it. A renumbering whose new number a later point of the same § frees waits for that
    point. Returns the ops so moved, with the date the law gave them."""
    out: dict[int, str] = {}
    for gi, g in enumerate(ordered):
        for loc in list(g.ops):
            op = loc.op
            if op.kind != "renumber" or not op.to:
                continue
            frees = next(
                (
                    h for h in ordered[gi + 1 :]
                    if h.source.id == g.source.id and h.top == g.top and h.in_force > g.in_force
                    and any(
                        o.op.kind == "renumber" and d in o.op.targets and d not in op.targets
                        for o in h.ops for d in op.to
                    )
                ),
                None,
            )  # fmt: skip
            if frees is None:
                continue
            g.ops.remove(loc)
            frees.ops.append(loc)
            frees.ops.sort(key=lambda x: x.instruction.line)
            out[id(op)] = g.in_force
    return out


def _everywhere_again(groups: list[Group]) -> list[Group]:
    """ "§ 52. Навсякъде в закона думите „Държавната агенция по стандартизация и метрология“ се
    заменят с …", in force on 9.11.2002, in a law whose new чл. 30ж, in force on 2.12.2002, is
    printed with the old name (ДВ бр. 93/2002, ЗТИП): the replacement holds for the texts the
    same law puts in force later, so it runs again on their day.

    It holds as well for the wordings an earlier law has already published and which enter into
    force later: "10. В останалите текстове на кодекса думата „комисията“ се заменя с
    „Комисията“" (ДВ бр. 104/2026, § 24, КСО, from 21.11.2026), where ДВ бр. 27/2026 writes
    sixty provisions anew with the old word from 1.01.2027. There it runs again only on the
    texts of those earlier laws: what a later law wrote is not older than the replacement. And
    not at all where a law after both still quotes the old words in such a wording: "В чл. 23,
    ал. 4 думите „и удостоверение за квалифициран електронен подпис“ се заличават" (ДВ бр.
    58/2019, § 7, ЗБЛД), two years after ДВ бр. 85/2017 replaced them everywhere in the law."""
    out: list[Group] = []
    #: by day: words a replacement carried out again puts in, which a still later one may quote
    put: dict[str, list[tuple[str, str, str]]] = {}
    for g in sorted(groups, key=lambda g: (g.source.promulgated, g.order)):
        ops = [
            loc for loc in g.ops
            if loc.op.everywhere and not loc.op.targets and loc.op.kind == "replace-words"
            and loc.op.old and loc.op.new and len(loc.op.old) >= 8
            and loc.op.old not in loc.op.new
        ]  # fmt: skip
        if not ops:
            continue
        late: dict[tuple[str, bool], list[Group]] = {}
        for h in groups:
            own = h.source.id == g.source.id
            if h.in_force > g.in_force and (
                own or (not h.source.ks and h.source.promulgated < g.source.promulgated)
            ):
                late.setdefault((h.in_force, own), []).append(h)
        waits = [h for (_, own), hs in late.items() if not own for h in hs]
        for (day, own), hs in sorted(late.items(), key=lambda x: x[0]):
            text = " ".join(x for h in hs for loc in h.ops for x in loc.op.payload or [])
            if not own:
                words = [loc.op.new for h in hs for loc in h.ops if loc.op.new]
                words += [w for d, _, w in put.get(day, []) if d < g.source.promulgated]
                text = " ".join([text, *words])
            # a text of theirs that an op carried out before this one has just changed is still
            # theirs
            texts = {h.source.id for h in hs} | {g.source.id} | {s for _, s, _ in put.get(day, [])}
            again = [
                replace(
                    loc,
                    op=replace(loc.op) if own
                    else replace(loc.op, again=True, texts_of=tuple(sorted(texts))),
                )
                for loc in ops
                if loc.op.old and re.search(re.escape(loc.op.old), text, _case_of(loc.op, own))
                and (own or not _still_quoted(loc.op, g, waits, groups))
            ]  # fmt: skip
            if again:
                put.setdefault(day, []).extend(
                    (g.source.promulgated, g.source.id, x.op.new) for x in again if x.op.new
                )
                out.append(
                    replace(g, ops=again, in_force=day, order=max(g.order, *(h.order for h in hs)))
                )
    return groups + out


def _still_quoted(op: AmendOp, g: Group, hs: list[Group], groups: list[Group]) -> bool:
    """A law after ``g`` quotes the words ``op`` replaced in a provision ``hs`` write anew."""
    units = [path_slug(t) for h in hs for loc in h.ops for t in loc.op.targets]
    return any(
        re.search(re.escape(op.old or ""), quoted, _case_of(op, False))
        and any(u == t or u.startswith(t + "/") or t.startswith(u + "/") for u in units)
        for z in groups
        if z.source.promulgated > g.source.promulgated and z.in_force >= min(h.in_force for h in hs)
        for loc in z.ops
        for quoted in (loc.op.old, loc.op.anchor)
        if quoted
        for t in map(path_slug, loc.op.targets)
    )


def _again(g: Group) -> bool:
    return any(loc.op.again for loc in g.ops)


def _case_of(op: AmendOp, own: bool) -> re.RegexFlag:
    """„комисията“ → „Комисията“ changes the case alone: a text with the capital has it done."""
    same = (op.old or "").lower() == (op.new or "").lower()
    return re.NOFLAG if same and not own else re.IGNORECASE


def run(
    base: ActState,
    base_source: Source,
    base_in_force: str,
    groups: list[Group],
    base_later: dict[str, str] | None = None,
    *,
    base_words: dict[str, tuple[str, str]] | None = None,
    base_earlier: dict[str, str] | None = None,
) -> History:
    """Apply all groups in in-force order and record per-unit versions.

    ``base_words`` maps a unit of the base to words of its text the base puts in force later
    than the rest, and that day („ал. 12, изречение второ“, ДВ бр. 51/2026, § 93, ЗПКСЛЗПД).
    ``base_later`` maps units of the base (by slug) to a later day the base itself puts them
    in force on: "Законът влиза в сила от 1 януари 2016 г., с изключение на чл. 48 – 52,
    които влизат в сила от 1 януари 2017 г." (ЗСч, ДВ бр. 95/2015, § 29). Until that day
    they are pending. ``base_earlier``: the other way round, units in force before the rest: „…
    с изключение на § 7, който влиза в сила от деня на обнародването“ (ЗПУ, ДВ бр. 31/2025)."""
    groups = _everywhere_again(groups)
    if not base_source.seed:
        # „§ 29. … в чл. 13 …“ of ДВ бр. 107/2003, in force on 13.12.2003, on the ЗОАРАКСД (бр.
        # 55/2003), in force itself only from 18.12.2003: no text of an act is in force before
        # the act is
        for g in groups:
            ahead = any(
                path_slug(t[:1]) in (base_earlier or {}) for x in g.ops for t in x.op.targets
            )
            if g.in_force < base_in_force and not ahead:
                g.in_force = base_in_force
                g.rule = f"{g.rule}; измененият акт влиза в сила на тази дата"
    hist = History(sources={base_source.id: base_source}, groups=groups)
    hist.base_in_force = base_in_force
    for g in groups:
        hist.sources[g.source.id] = g.source
    snaps: list[tuple[str, dict[str, Snap]]] = [(base_in_force, _snapshot(base))]
    held: list[tuple[str, dict[str, Snap]]] = [(base_in_force, {})]
    ordered = sorted(groups, key=lambda g: (g.in_force, g.source.promulgated, g.order))
    deferred = _defer_held_slots(ordered)
    i = 0
    while i < len(ordered):
        date = ordered[i].in_force
        base.today = date
        while i < len(ordered) and ordered[i].in_force == date:
            if ordered[i].source.ks and i > 0 and ordered[i - 1].in_force == date:
                # a ruling that voids units created the same day (a point of an amending
                # act voided before it entered into force): record them as created first,
                # so their pending period dates from that act's promulgation
                snaps.append((date, _snapshot(base)))
            elif (
                ordered[i].own_day is not None
                and i > 0
                and ordered[i - 1].in_force == date
                and ordered[i - 1].own_day is None
            ):
                # so are the units a later act changes or repeals before their day
                snaps.append((date, _snapshot(base)))
            elif _again(ordered[i]) and i > 0 and not _again(ordered[i - 1]):
                # so are the units of an earlier law that a later one, already in force, changes
                snaps.append((date, _snapshot(base)))
            # "§ 33. Създава се нов чл. 148а … § 34. Досегашният чл. 148а става чл. 148б …
            # § 35. Досегашният чл. 148б става чл. 148в" (ДВ бр. 51/2007): a cascade of
            # whole articles spread over §§ of one act is one group for ordering
            run_ = [ordered[i]]
            while (
                (
                    _moves_articles(run_[-1])
                    # "§ 24. Досегашният чл. 69д става чл. 69ж и в него ал. 3 се отменя. § 25.
                    # Досегашният чл. 69е става чл. 69з …" (ДВ бр. 86/2006): the cascade goes on;
                    # "§ 33. Досегашният чл. 29 става чл. 30 и се изменя така: … § 34.
                    # Досегашният чл. 30 става чл. 29 и в него …" (ДВ бр. 114/2003, ЗЗВВХВС):
                    # two §§ that trade two articles' numbers
                    or _moves_articles(run_[-1], some=True)
                    or (len(run_) > 1 and (_headings_only(run_[-1]) or _repeals_articles(run_[-1])))
                )
                and i + len(run_) < len(ordered)
                and (nx := ordered[i + len(run_)]).in_force == date
                and nx.source.id == run_[0].source.id
                and _secs_meet(run_, nx)
                and (
                    _moves_articles(nx)
                    or _moves_articles(nx, some=True)
                    # "§ 21. Създава се нов чл. 69д … § 22. В глава пета в заглавието на
                    # раздел IIб думите … се заличават. § 23. Досегашният чл. 69г става чл.
                    # 69е …" (ДВ бр. 86/2006, ЗППЦК): a § on a heading inside the cascade
                    or (
                        (_headings_only(nx) or _repeals_articles(nx))
                        and i + len(run_) + 1 < len(ordered)
                        and (nn := ordered[i + len(run_) + 1]).in_force == date
                        and nn.source.id == run_[0].source.id
                        and (_moves_articles(nn) or _moves_articles(nn, some=True))
                    )
                )
            ):
                run_.append(nx)
            while (
                run_
                and len(run_) > 1
                and (
                    _headings_only(run_[-1])
                    or (_repeals_articles(run_[-1]) and not _moves_articles(run_[-1], some=True))
                )
            ):
                run_.pop()
            if len(run_) == 1 or not (
                _moves_articles(run_[0])
                or (_moves_articles(run_[0], some=True) and _moves_articles(run_[1], some=True))
            ):
                run_ = run_[:1]
            contiguous = len(run_)
            if len(run_) > 1 and any(_moves_headings(g) for g in run_):
                # "§ 75. В глава десета се създават нови раздел III … § 76. Досегашният раздел
                # III … става раздел VI … § 83. … досегашният раздел IV става раздел VIII … §
                # 97. … досегашният раздел VI става раздел Х. § 100. … досегашният раздел VII
                # става раздел ХI …" (ДВ бр. 65/2006, ЗВ): one cascade of раздели spread over
                # §§ that amend articles between them; its later §§ join it
                later = [
                    g for g in ordered[i + contiguous :]
                    if g.in_force == date and g.source.id == run_[0].source.id
                    and _moves_headings(g)
                    and (_moves_articles(g) or _moves_articles(g, some=True))
                ]  # fmt: skip
                run_ += later
                ordered = [g for g in ordered if not any(g is x for x in later)]
            owner: dict[int, Group] = {}
            pairs = []
            revives: list[tuple[AmendOp, Group]] = []
            for g in run_:
                for loc in g.ops:
                    owner[id(loc.op)] = g
                    if loc.op.kind == "revive":
                        revives.append((loc.op, g))
                        continue
                    pairs.append(
                        (
                            loc.op,
                            Change(
                                "amended",
                                g.source.id,
                                g.top,
                                g.top_label,
                                loc.op.raw,
                                day=g.in_force,
                            ),
                        )
                    )
            # one ruling voids two amending laws (бр. 20 and 40/1995, ДВ бр. 66/1995, ЗВСОНИ,
            # чл. 6): the later law is undone first, and the text before the earlier one stands
            revived = [
                _revive(base, op, g=g, ordered=ordered, snaps=snaps, hist=hist)
                for op, g in sorted(revives, key=lambda x: _voided_issue(x[0]), reverse=True)
            ]
            done = revived + apply_group(base, pairs)
            for st in done:
                if (was := deferred.get(id(st.op))) is not None:
                    st.warnings.append(
                        f"in force {was} by the law, but its new number is taken until a "
                        f"later point of the same § frees it; applied with that point"
                    )
            hist.steps += [(owner[id(s.part_of or s.op)], s) for s in done]
            i += contiguous
        snaps.append((date, _snapshot(base)))
        held.append((date, _held_snapshot(base)))
    base.unplaced()
    hist.final = base
    unborn: dict[str, Snap] = {}
    if base_later:
        hist.base_later = dict(base_later)
        unborn = {
            k: v for k, v in snaps[0][1].items()
            if any(k == x or k.startswith(x + "/") for x in base_later)
        } if snaps else {}  # fmt: skip
        snaps = _defer_base_units(snaps, base_later)
    for slug, (words, day) in (base_words or {}).items():
        snaps = _defer_base_units(snaps, {"": day})  # a snapshot on that day
        for d, snap in snaps:
            if d < day and slug in snap and snap[slug].node.text:
                node = _copy.copy(snap[slug].node)
                node.text = (node.text or "").replace(words, "")
                snap[slug] = Snap(node)
    hist.base_earlier = dict(base_earlier or {})
    hist.versions = _versions(snaps, hist, base_source, unborn)
    hist.parallel = _versions(held, hist, base_source)
    return hist


def _text_before(snaps: list[tuple[str, dict[str, Snap]]], first: str) -> dict[str, Snap] | None:
    """The text the day before ``first``; for a law in force from the act's own first day (ДВ бр.
    50/2008 on the ГПК, both from 1.03.2008) the text as promulgated."""
    before = next((snap for day, snap in reversed(snaps) if day < first), None)
    if before is None and snaps and snaps[0][0] == first:
        return snaps[0][1]
    return before


def _voided_issue(op: AmendOp) -> tuple[int, int]:
    """The ДВ issue of the law a ruling voids („40/1995 …“), by year and number."""
    m = re.match(r"^(\d+)/(\d+)", op.anchor or "")
    return (int(m[2]), int(m[1])) if m is not None else (0, 0)


def ruling_note(op: AmendOp, source: Source, *, live: bool = True) -> str:
    """What ``cause.ruling`` says of a wording a ruling brought back: the ruling, its ДВ issue
    and the change it struck, so that the text is not taken for a new enactment. A unit that
    was not in force before that change either (``live`` false: Конституция чл. 129, ал. 4,
    voided in 2006; чл. 130, ал. 5) shows no text, and the note says so."""
    m = re.match(r"^(\d+/\d+)(?:\s+(§.*))?$", op.anchor or "")
    if m is None:
        return source.title
    ruling = f"{source.title} (ДВ, бр. {source.dv.number}/{source.dv.year})"
    named = re.search(r"\b(?:осъществени|изменен[аио]?)\s+с\s+(§.*?)\s+от\s+(?!§)", op.raw)
    section = m[2] or (named[1] if named else None)
    if section is None:
        return (f"{ruling} обявява за противоконституционен закона в ДВ, бр. {m[1]}, който "
                "измени тази разпоредба. "
                + ("Показан е текстът отпреди него." if live
                   else "И преди него разпоредбата не е действала."))  # fmt: skip
    return (f"{ruling} обявява за противоконституционно изменението с {section} от закона в "
            f"ДВ, бр. {m[1]}. "
            + ("Показан е текстът отпреди това изменение." if live
               else "И преди това изменение разпоредбата не е действала."))  # fmt: skip


def _revived(old: Node, op: AmendOp, g: Group) -> Node:
    """The unit as it stood before the struck change, with the ruling as the source of it."""
    back = _copy.copy(old)
    note = ruling_note(op, g.source, live=old.status == "live")
    back.change = Change("amended", g.source.id, g.top, g.top_label, op.raw, ruling=note)
    return back


def _revive(
    st: ActState,
    op: AmendOp,
    *,
    g: Group,
    ordered: list[Group],
    snaps: list[tuple[str, dict[str, Snap]]],
    hist: History,
) -> Step:
    """A КС ruling voids a whole amending law (``op.anchor``: its ДВ issue, "103/2009"):
    every unit the law changed takes back the words it had the day before the law entered
    into force, and a unit it created is voided ("Обявява за противоконституционен Закона за
    изменение на Закона за Националния архивен фонд", КС, ДВ бр. 43/2010). A law that moved
    units (a renumbering) is not undone: the step fails."""
    step = Step(op, g.source.id, ok=False)
    # "103/2009" (the whole law) or "51/1996 § 4" / "64/2025 § 45, т. 3" (one § or point)
    ma = re.match(r"^(\d+)/(\d+)(?:\s+§\s*(\d+)(?:,\s*т\.\s*(\d+))?)?$", op.anchor or "")
    if ma is None:
        step.reason = f"the voided law not understood: {op.anchor}"
        return step
    number, year = int(ma[1]), int(ma[2])
    sec, item = (int(ma[3]) if ma[3] else None), (int(ma[4]) if ma[4] else None)
    law = [h for h in ordered if not h.source.ks
           and (h.source.dv.number, h.source.dv.year) == (number, year)]  # fmt: skip
    steps = [s for h, s in hist.steps if h in law]
    if sec is not None:
        return _revive_point(st, op, g=g, law=law, hist=hist, snaps=snaps, sec=sec, item=item)
    if not law or not steps:
        step.reason = f"no steps of the amending law of ДВ бр. {number}/{year} to undo"
        return step
    first = min(h.in_force for h in law)
    before = _text_before(snaps, first)
    if before is None:
        step.reason = "no text before the voided law"
        return step
    named = {path_slug(t) for t in op.targets}
    if named:
        # the ruling names the units whose new wording it voids; the law's other changes stay
        def on(s: Step) -> bool:
            return any(x == n or x.startswith(n + "/") for x in s.touched for n in named)

        if any(s.ok and on(s) and h not in law and h.in_force >= first for h, s in hist.steps):
            step.reason = "a later law changed the same units: its words build on the voided ones"
            return step
        if any(s.op.kind == "renumber" and s.ok and on(s) for s in steps):
            step.reason = "the voided law renumbered the units: its changes cannot be undone"
            return step
    if not named and any(s.op.kind == "renumber" and s.ok for s in steps):
        later = [h for h, s in hist.steps if h not in law and h.in_force >= first and s.ok]
        if later:
            step.reason = "the voided law renumbered units: its changes cannot be undone"
            return step
        # "Обявява за противоконституционен Закона за изменение и допълнение на Закона за
        # възстановяване собствеността …" (КС, ДВ бр. 94/1995, on the ЗИД of бр. 87/1995, which
        # renumbered §§ and retitled a zone), and no other law changed the act since: the
        # act's text of the day before that law, whole; what the law alone created is voided
        gone = [k for k in st.nodes if k not in before]
        for slug, snap in before.items():
            cur = st.nodes.get(slug)
            if cur is None or Snap(cur).key() != snap.key():
                st.nodes[slug] = _revived(snap.node, op, g)
        for slug in gone:
            nd = st.nodes[slug]
            if nd.status != "voided":
                nd.status = "voided"
                nd.change = Change("ks-voided", g.source.id, g.top, g.top_label, op.raw)
        step.ok = True
        step.touched = sorted({*before, *gone})
        step.warnings.append("the voided law renumbered units: the text before it, whole")
        return step
    touched = named or {t for s in steps if s.ok for t in s.touched}
    under = {k for k in st.nodes if any(k == t or k.startswith(t + "/") for t in touched)}
    under |= {k for k in before if any(k == t or k.startswith(t + "/") for t in touched)}
    for slug in sorted(under, key=lambda k: k.count("/")):
        if slug in before:
            st.nodes[slug] = _revived(before[slug].node, op, g)
        elif (n := st.nodes.get(slug)) is not None and n.status != "voided":
            n.status = "voided"
            n.change = Change("ks-voided", g.source.id, g.top, g.top_label, op.raw)
    step.ok = True
    step.touched = sorted(under)
    return step


def _revive_point(
    st: ActState,
    op: AmendOp,
    *,
    g: Group,
    law: list[Group],
    hist: History,
    snaps: list[tuple[str, dict[str, Snap]]],
    sec: int,
    item: int | None,
) -> Step:
    """A КС ruling voids one § (or one point of a §) of an amending law that changed text
    the act had: every unit that § changed takes back the words it had the day before the
    law entered into force, from the ruling's day; a unit the § created is voided. Not when
    another § of the same law, or a later law, changed the same unit since (their words
    build on the voided ones), nor when the § moved units."""
    step = Step(op, g.source.id, ok=False)

    def of_point(h: Group, s: Step) -> bool:
        if not (h.top and h.top[0].t == "sec" and h.top[0].n == sec):
            return False
        if item is None:
            return True
        return bool(re.match(rf"^(?:§\s*\d+[а-я]?,\s*)?т\.\s*{item}\b", s.op.unit or "")) or (
            f"/t-{item}" in (s.op.unit or "")
        )

    mine = [(h, s) for h, s in hist.steps if h in law and of_point(h, s)]
    ids = {id(s) for _, s in mine}
    if not mine:
        step.reason = f"no steps of § {sec} of the law of ДВ бр. {op.anchor} to undo"
        return step
    if any(s.op.kind == "renumber" and s.ok for _, s in mine):
        step.reason = "the voided § renumbered units: its changes cannot be undone"
        return step
    first = min(h.in_force for h, _ in mine)
    before = _text_before(snaps, first)
    if before is None:
        step.reason = "no text before the voided law"
        return step
    touched = {t for _, s in mine if s.ok for t in s.touched}
    if not touched:
        step.reason = "the voided § changed nothing here"
        return step
    since = [
        (h, s)
        for h, s in hist.steps
        if s.ok and id(s) not in ids and h.in_force >= first and set(s.touched) & touched
    ]
    if since:
        h, _ = since[0]
        step.reason = (
            f"{h.source.short} ({h.top_label}) changed the same units after the voided §: "
            "its words build on the voided ones"
        )
        return step
    under = {k for k in st.nodes if any(k == t or k.startswith(t + "/") for t in touched)}
    # the points the voided wording dropped come back too (чл. 130а, ал. 2, т. 1–8 of the
    # Конституция: rewritten by § 16 of ДВ бр. 106/2023, voided by КС Решение № 13/2024)
    under |= {k for k in before if any(k == t or k.startswith(t + "/") for t in touched)}
    for slug in sorted(under, key=lambda k: k.count("/")):
        if slug in before:
            st.nodes[slug] = _revived(before[slug].node, op, g)
        elif (n := st.nodes.get(slug)) is not None and n.status != "voided":
            n.status = "voided"
            n.change = Change("ks-voided", g.source.id, g.top, g.top_label, op.raw)
    step.ok = True
    step.touched = sorted(under)
    return step


def _defer_base_units(
    snaps: list[tuple[str, dict[str, Snap]]], later: dict[str, str]
) -> list[tuple[str, dict[str, Snap]]]:
    """Leave the base's later units (and the units under them) out of every snapshot before
    their day, with a snapshot on that day so they start on it."""
    out = list(snaps)
    for day in sorted(set(later.values())):
        if any(d == day for d, _ in out):
            continue
        before = [k for k, (d, _) in enumerate(out) if d < day]
        if before:
            k = before[-1]
            out.insert(k + 1, (day, dict(out[k][1])))
    res: list[tuple[str, dict[str, Snap]]] = []
    for d, snap in out:
        hide = [x for x, day in later.items() if d < day]
        res.append((d, {k: v for k, v in snap.items()
                        if not any(k == x or k.startswith(x + "/") for x in hide)}))  # fmt: skip
    return res


def _held_snapshot(st: ActState) -> dict[str, Snap]:
    """The units kept aside in numbering clashes, by the slug they share."""
    return {n.slug: Snap(_copy.copy(n)) for h in st.held for n in h.nodes}


def _snapshot(st: ActState) -> dict[str, Snap]:
    return {slug: Snap(_copy.copy(n)) for slug, n in st.nodes.items()}


def _versions(
    snaps: list[tuple[str, dict[str, Snap]]],
    hist: History,
    base_source: Source,
    unborn: dict[str, Snap] | None = None,
) -> dict[str, list[VersionRec]]:
    out: dict[str, list[VersionRec]] = {}
    slugs: list[str] = []
    #: day → (law, words) of the changes carried out again on it (``again``)
    again: dict[str, set[tuple[str, str | None]]] = {}
    for g in filter(_again, hist.groups):
        again.setdefault(g.in_force, set()).update((g.source.id, x.op.raw) for x in g.ops)

    #: (law, words) of a repeal of what still waited for its day → the day of that law
    unmade = {
        (g.source.id, x.op.raw): g.own_day
        for g in hist.groups
        if g.own_day is not None
        for x in g.ops
        if x.op.kind == "repeal"
    }

    def waiting(day: list[VersionRec]) -> VersionRec | None:
        """The wording of the day as the law that wrote it published it."""
        done = again[day[-1].start]
        own = [r for r in day
               if (c := r.node.change) is None or (c.source, c.raw) not in done]  # fmt: skip
        return own[-1] if own else None

    for _, s in snaps:
        slugs += [k for k in s if k not in out]
        for k in s:
            out.setdefault(k, [])
    for slug in slugs:
        recs: list[VersionRec] = []
        prev: Snap | None = None
        for date, s in snaps:
            cur = s.get(slug)
            if (
                prev is not None
                and cur is not None
                and prev.node.status == cur.node.status == "repealed"
                and prev.node.lineage == cur.node.lineage
                and cur.node.change is not None
                and cur.node.change.type == "amended"
            ):
                # words changed in a unit repealed before: чл. 15, ал. 10 of ЗМСФТРОМУ, repealed by
                # ДВ бр. 49/2025, § 20 and named by бр. 54/2025, § 19; it stays as it went
                cur = prev
            if prev is not None and (cur is None or cur.key() != prev.key()):
                recs[-1].stop = date
            if cur is not None and (prev is None or cur.key() != prev.key()):
                src = hist.sources.get(
                    cur.node.change.source if cur.node.change else "", base_source
                )
                recs.append(VersionRec(date, None, cur.node.status, cur.node, src.promulgated, src))
            prev = cur
        orig = recs[0] if recs else None
        made = orig  # as the act itself gave it
        by_day: dict[str, list[VersionRec]] = {}
        for r in recs:
            by_day.setdefault(r.start, []).append(r)
        recs = [r for r in recs if r.stop is None or r.stop > r.start]
        for a, b in list(pairwise(recs)):
            if a.stop == b.start and Snap(a.node).key() == Snap(b.node).key():
                # a law's own words, overwritten and carried out again on one day (``again``)
                b.start, b.published = a.start, a.published
                recs.remove(a)
            elif a.stop is not None and a.stop < b.start and b.start in again:
                # created again after a while without it, and changed the same day (КСО чл. 180а,
                # ал. 1, т. 1: ДВ бр. 27/2026, then бр. 104/2026)
                b.pending_from = waiting(by_day[b.start])
        if recs and orig is not None and orig is not recs[0] and orig.start == recs[0].start:
            # created and changed on one day: the pending period is the creating act's
            if orig.start in again:
                orig = waiting(by_day[orig.start])
            recs[0] = VersionRec(recs[0].start, recs[0].stop, recs[0].status, recs[0].node,
                                 recs[0].published, recs[0].source, pending_from=orig)  # fmt: skip
            gone = recs[0].node.change
            if recs[0].status == "repealed" and gone is not None and orig is not None:
                # чл. 10, ал. 3 of ЗЧРБ (ДВ бр. 9/2011, § 8, for 10.07.2018), repealed by бр.
                # 97/2016, § 15: it waits no longer from the day of that law, not from its own
                day_ = unmade.get((gone.source, gone.raw))
                if day_ is not None and orig.published < day_ < recs[0].start:
                    recs[0].start = day_
        if recs and unborn and slug in unborn and recs[0].status == "repealed":
            # "чл. 39, който влиза в сила от 18 октомври 2018 г." (ЗОП, ПЗР § 29, as ДВ бр.
            # 63/2017, § 68 put it), repealed that day by ДВ бр. 86/2018: never in force,
            # pending from the base's promulgation with the base's text
            r0 = recs[0]
            born = VersionRec(r0.start, None, "pending", unborn[slug].node,
                              base_source.promulgated, base_source)  # fmt: skip
            recs[0] = VersionRec(r0.start, r0.stop, r0.status, r0.node, r0.published, r0.source,
                                 pending_from=born)  # fmt: skip
        if not recs:
            # in force for no day at all: ЗКПО чл. 182, т. 1–3 (бр. 105/2006, in force
            # 1.01.2007) became ал. 1, т. 1–3 by бр. 110/2007, § 39, in force from 1.01.2007
            # too. Not a unit of the act's history.
            del out[slug]
            continue
        early = next((day for x, day in hist.base_earlier.items()
                      if slug == x or slug.startswith(x + "/")), None)  # fmt: skip
        if early is not None and recs[0].source is base_source and recs[0].pending_from is None \
                and early < recs[0].start == hist.base_in_force:  # fmt: skip
            recs[0].start = early
        elif (
            early is not None
            and made is not None
            and made.source is base_source
            and recs[0].source is not base_source
            and early < recs[0].start == hist.base_in_force
        ):
            # § 8 of ЗАРИДСНПНП, in force from the promulgation (ДВ бр. 62/2018, § 9, т. 1), written
            # anew on the day the rest of the law takes effect (бр. 13/2019, § 9)
            recs[0].pending_from = None
            recs.insert(0, VersionRec(early, recs[0].start, made.node.status, made.node,
                                      made.published, made.source))  # fmt: skip
        _pending(recs)
        out[slug] = recs
    return out


def _pending(recs: list[VersionRec]) -> None:
    """Promulgated but not yet in force: a unit that did not exist before."""
    if not recs:
        return
    first = recs[0]
    made = first.pending_from or first
    # A seed's units were in force before the seed was taken; they were never pending.
    if made.published < first.start and not made.source.seed:
        recs.insert(
            0,
            VersionRec(
                made.published, first.start, "pending", made.node, made.published, made.source
            ),
        )
    for k in range(len(recs) - 1, 0, -1):
        a, b = recs[k - 1], recs[k]
        m = b.pending_from or b
        if a.stop is not None and a.stop < b.start and m.published < b.start:
            gap_from = max(a.stop, m.published)
            recs.insert(k, VersionRec(gap_from, b.start, "pending", m.node, m.published, m.source))


__all__ = [
    "DEFAULT_DAYS",
    "Group",
    "History",
    "Source",
    "VersionRec",
    "add_months",
    "build_groups",
    "in_force_date",
    "resolve_in_force",
    "ruling_day",
    "run",
]
