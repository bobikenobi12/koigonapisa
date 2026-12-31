// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Act, Finding, Reference, Unit, Version } from "@murtvi/schema";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { formatDate } from "@/lib/format";
import { issueKey } from "@/lib/legal/changes";
import { citeState, worstFirst } from "@/lib/legal/cite-state";
import { splitRuns } from "@/lib/legal/highlight";
import { citingSlug, isSecond } from "@/lib/legal/second-unit";
import { hasTable, sliceRuns, versionText } from "@/lib/legal/text-table";
import type { RefMark } from "@/lib/legal/ref-mark";
import { partsOn, tableOn, wordsOf, type Part } from "@/lib/provision-text";
import { ageOf } from "@/lib/ui/blame";
import { stateOfVersion } from "@/lib/ui/state";
import { CiteLink } from "../ui/cite";
import { LawQuote, ProvisionText, type Blame, type ProvisionRow } from "../ui/law";
import { LawText } from "../ui/law-text";
import { TextLink } from "../ui/link";
import { StateMark, Strike, TierMark } from "../ui/marks";
import { Table } from "../ui/table";
import { byOf, shortIssue } from "./words";

/** A reference of the text with what is known about it on the day. */
export interface MarkedRef {
  ref: Reference;
  mark: RefMark;
  finding?: Finding;
  /** The page it leads to, with the day; none when we do not publish the act. */
  href?: string;
}

interface Props {
  act: Pick<Act, "summary">;
  /** The provision and its parts (lib/view.ts unitsUnder). */
  units: Unit[];
  day: string;
  /** The references in force on the day; those of other texts are left out. */
  refs: MarkedRef[];
  /** The words are no longer law: struck through. */
  dead?: { text: string };
}

/** At most this many problems beside one row; the rest are in the list under the text. */
const NOTES = 3;

/** The words of one part, its citations drawn as what they lead to. */
function Words({ text, refs, label }: { text: string; refs: MarkedRef[]; label: string }) {
  const runs = splitRuns(
    text,
    worstFirst(refs).map((r) => ({ quote: r.ref.quote, hint: r.ref.start !== undefined && r.ref.end !== undefined ? { start: r.ref.start, end: r.ref.end } : undefined, mark: r })),
  );
  const draw = (from: number, to: number) => (
    <>
      {sliceRuns(runs, from, to).map((run, i) => {
        if (!run.mark) return run.text;
        const { ref, mark, finding, href } = run.mark;
        // a provision that never was has no page: the problem's page tells about it
        const to = href ?? (finding ? `/nahodka/${finding.id}` : undefined);
        return (
          <CiteLink key={i} href={to} state={citeState(mark, finding)} inspect={to ? ref.id : undefined}>
            {run.text}
          </CiteLink>
        );
      })}
    </>
  );
  return <LawText text={text} draw={draw} label={label} />;
}

const issueOf = (v: Version | undefined) => (v?.cause.dv ? issueKey(v.cause.dv) : (v?.cause.type ?? ""));

/**
 * The provision as it was printed, for one day: a row for each алинея, its точки and букви inside.
 * On the left which issue of ДВ wrote the row; where a точка was written by another issue than the
 * words above it, a new row starts, so the answer is never wrong. On the right the problems of the
 * row's citations.
 */
export function TextOnDay({ act, units, day, refs, dead }: Props) {
  const t = useTranslations("provision");
  const kinds = useTranslations("kind");
  const { slug } = act.summary;

  if (dead) {
    return (
      <div data-testid="provision-text" className="k-room">
        <LawQuote className="max-w-[38em]"><Strike text={dead.text} label={units[0]?.label} /></LawQuote>
      </div>
    );
  }

  const table = tableOn(units, day);
  const inTable = new Set(table ? units.filter((u) => u.path.some((s) => s.t === "col")).flatMap((u) => [u.slug, u.slug.slice(0, u.slug.lastIndexOf("/"))]) : []);
  const parts = partsOn(units, day).filter((p, i) => i === 0 || !inTable.has(p.unit.slug));
  const gone = (p: Part) => p.version?.status === "repealed" || p.version?.status === "voided";
  // a repealed алинея stands for its точки
  const under = (p: Part) => parts.some((x) => x !== p && x.depth > 0 && gone(x) && p.unit.slug.startsWith(`${x.unit.slug}/`));
  const shown = parts.filter((p, i) => wordsOf(p.version) || (i > 0 && !table && gone(p) && !under(p)));
  const days = shown.map((p) => p.version!.span.from);
  const byUnit = new Map<string, MarkedRef[]>();
  for (const r of refs) {
    const at = citingSlug(units, r.ref, day);
    if (at !== undefined) byUnit.set(at, [...(byUnit.get(at) ?? []), r]);
  }

  const blameOf = (p: Part, above: Part | undefined): Blame => {
    const v = p.version!;
    return {
      issue: v.cause.dv ? shortIssue(v.cause.dv) : t("cause.seed"),
      by: byOf(v.cause, t),
      ...(v.cause.dv && v.cause.type !== "enacted" ? { href: `/akt/${slug}/izmenenia/${issueKey(v.cause.dv)}` } : {}),
      age: ageOf(v.span.from, days),
      same: above !== undefined && issueOf(above.version) === issueOf(v),
      dead: v.status === "repealed" || v.status === "voided",
    };
  };

  const body = (p: Part): ReactNode => {
    const v = p.version!;
    if (v.status === "repealed" || v.status === "voided") {
      return (
        <StateMark state={stateOfVersion(v.status)}>
          {t(`struckPart.${v.status}`, { date: formatDate(v.span.from, "bg") })}
        </StateMark>
      );
    }
    const words = <Words text={versionText(v)!} refs={byUnit.get(p.unit.slug) ?? []} label={p.unit.label} />;
    if (v.status !== "pending") return words;
    return (
      <>
        {words} <StateMark state="pending" />
      </>
    );
  };

  const rows: (ProvisionRow & { parts: Part[] })[] = [];
  let group: { marker: string; own?: ReactNode; under: Part[]; key: string }[] = [];
  const close = () => {
    const row = rows.at(-1);
    if (row && group.length) {
      row.items = group.map((g) => ({
        marker: g.marker,
        text: (
          <>
            {g.own}
            {g.under.map((u) => (
              <div key={u.unit.slug} className="mt-1.5 grid grid-cols-[1.9em_minmax(0,1fr)]" style={u.depth > 3 ? { paddingLeft: `${(u.depth - 3) * 1.5}em` } : undefined}>
                <span className="text-ink-3">{u.marker}</span>
                <div>{body(u)}</div>
              </div>
            ))}
          </>
        ),
      }));
    }
    group = [];
  };
  // where the точки start: under the article itself, or one step down under an алинея
  let base = 0;
  shown.forEach((p, i) => {
    const above = shown[i - 1];
    const own = p.depth === 0 || p.unit.path.at(-1)?.t === "para" || (p.depth === 1 && ["part", "section", "row"].includes(p.unit.path.at(-1)!.t));
    const other = above !== undefined && issueOf(above.version) !== issueOf(p.version);
    if (own) {
      close();
      base = p.depth;
      rows.push({ id: p.depth && !isSecond(units[0]!.slug) ? p.unit.slug.slice(units[0]!.slug.length + 1).replaceAll("/", "-") : undefined, marker: p.marker || undefined, text: body(p), block: hasTable(versionText(p.version) ?? ""), blame: blameOf(p, above), parts: [p] });
      return;
    }
    if (!rows.length || other) {
      close();
      rows.push({ text: null, blame: blameOf(p, above), parts: [] });
    }
    rows.at(-1)!.parts.push(p);
    if (p.depth <= base + 1 || !group.length) {
      if (p.depth <= base + 1) group.push({ marker: p.marker, own: body(p), under: [], key: p.unit.slug });
      else group.push({ marker: "", under: [p], key: p.unit.slug });
    } else group.at(-1)!.under.push(p);
  });
  close();

  const withNotes = rows.map(({ parts: mine, ...row }) => {
    const bad = mine.flatMap((p) => (byUnit.get(p.unit.slug) ?? []).filter((r) => r.finding));
    const once = bad.filter((r, i) => bad.findIndex((x) => (x.finding!.range ?? x.finding!.id) === (r.finding!.range ?? r.finding!.id)) === i);
    if (!once.length) return row;
    return {
      ...row,
      note: (
        <ul className="grid gap-3">
          {once.slice(0, NOTES).map(({ finding: f }) => (
            <li key={f!.id}>
              <TextLink href={`/nahodka/${f!.id}`}>{kinds(f!.kind)}</TextLink>
              <span className="mt-0.5 block">{f!.tgt.label}</span>
              <TierMark tier={f!.tier} className="mt-1" />
            </li>
          ))}
          {once.length > NOTES ? <li><a href="#problemi" className="k-link">{t("moreNotes", { count: once.length - NOTES })}</a></li> : null}
        </ul>
      ),
    };
  });

  return (
    <>
      {withNotes.length ? <ProvisionText rows={withNotes} /> : null}
      {table ? (
        <div className="relative mt-4 overflow-x-clip" data-testid={withNotes.length ? undefined : "provision-text"}>
          <Table caption={units[0]!.label} columns={table.columns.map((label, i) => ({ key: String(i), label }))} rows={table.rows} />
        </div>
      ) : null}
    </>
  );
}
