// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Unit } from "@murtvi/schema";
import { useTranslations } from "next-intl";
import { formatDate } from "@/lib/format";
import { issueKey } from "@/lib/legal/changes";
import type { HistoryEvent, PartChange, Ruling } from "@/lib/provision-history";
import { plainTextOn } from "@/lib/provision-text";
import { bareLabel } from "@/lib/ui/cite-words";
import { ScopedMessages } from "../scoped-messages";
import { Label } from "./label";
import { InForceStrip, type SpanState, type StripRow } from "../ui/in-force-strip";
import { LawQuote } from "../ui/law";
import { Meta, Rows } from "../ui/layout";
import { TextLink } from "../ui/link";
import { Badge } from "../ui/marks";
import { Disclosure } from "../ui/navigation";
import { DiffLegend, WordDiff } from "../ui/word-diff";
import { CompareVersions } from "./compare-versions";
import { byOf, shortIssue, under } from "./words";
import { joined } from "@/lib/ui/cite-words";

/** At most so many lines of parts in the picture; past that it says nothing at a glance. */
const LINES = 10;
/** The changes shown open in the list; older ones are behind one line. */
const OPEN = 3;
/** Of one change, so many parts stand open; the rest are behind one line. */
const PARTS = 6;
/** So many letters of before and after travel with the page; the rest is on the page of its issue. */
const DIFFS = 60_000;

const STATE: Record<string, SpanState> = { live: "live", repealed: "dead", voided: "dead", pending: "soon" };

function stripRows(units: Unit[], day: string, asOf: string, name: (u: Unit) => string): StripRow[] {
  const own = units.filter((u) => u.versions.some((v) => v.text));
  const parts = own.length > LINES ? own.filter((u) => u.path.length <= units[0]!.path.length + 1) : own;
  if (parts.length > LINES) return [];
  return parts.map((u) => ({
    key: u.slug,
    label: name(u),
    spans: u.versions.filter((v) => v.span.from <= asOf).map((v) => {
      const now = v.span.from <= day && (!v.span.to || day < v.span.to);
      return { from: v.span.from, ...(v.span.to ? { to: v.span.to } : {}), state: v.status === "live" && !now ? "other" : STATE[v.status]! };
    }),
  }));
}

/** The changes, newest first, and which of them travel with their words. */
function newestFirst(events: HistoryEvent[], firstSize: number): { e: HistoryEvent; diff: boolean }[] {
  // the first text has its place kept: every later one is read against it
  let left = DIFFS - firstSize;
  return [...events].reverse().map((e) => {
    const size = e.parts.reduce((n, p) => n + (p.before?.length ?? 0) + (p.after?.length ?? 0), 0);
    const diff = !e.first && size <= left;
    if (diff) left -= size;
    return { e, diff };
  });
}

function Change({ part, self }: { part: PartChange; self: string }) {
  const t = useTranslations("provision");
  return (
    <li className="k-room py-3">
      {part.label === self && part.kind === "amended" ? null : (
        <p className="mb-1.5 text-small text-ink-2">
          {part.label === self ? null : <b className="font-semibold text-ink"><Label label={under(part.label, self)} /> </b>}
          {t(`change.${part.kind}`)}
        </p>
      )}
      {part.kind === "renumbered" ? null : <WordDiff before={part.before ?? ""} after={part.after ?? ""} label={part.label} small className="max-w-[46em] [overflow-wrap:anywhere]" />}
    </li>
  );
}

/** The rulings the list of changes does not say (lib/provision-history.ts rulingsLeft), in its words. */
export function Rulings({ rulings, self }: { rulings: Ruling[]; self: string }) {
  const t = useTranslations("provision");
  return (
    <div data-testid="rulings" className="space-y-2 py-4">
      {rulings.map((r) => (
        <Meta key={`${r.from}-${r.cause.ruling}`}>
          {r.labels.length ? <b className="font-semibold text-ink">{r.labels.map((l) => under(l, self)).join(", ")}</b> : null}
          <span>{t("fromDay", { date: formatDate(r.from, "bg") })}</span>
          {r.cause.dv ? <span>{joined(shortIssue(r.cause.dv))}</span> : null}
          <span>{byOf(r.cause, t)}</span>
          <span>{r.cause.ruling}</span>
        </Meta>
      ))}
    </div>
  );
}

/** „История на измененията“: when each part had which words, every change with its words, and any two days side by side. */
export function History({ act, units, events, day, asOf, from }: { act: { slug: string; short: string }; units: Unit[]; events: HistoryEvent[]; day: string; asOf: string; from: string }) {
  const t = useTranslations("provision");
  const self = units[0]!;
  const page = `/akt/${act.slug}/${self.slug}`;
  const at = (d: string) => (d === asOf ? page : `${page}?den=${d}`);
  const label = bareLabel(self.label, act.short);
  const rows = events.length > 1 ? stripRows(units, day, asOf, (u) => (u === self ? t("ownText") : u.label.replace(`${self.label}, `, ""))) : [];
  const whole = plainTextOn(units, events[0]!.day) ?? "";
  const original = whole.length <= DIFFS ? whole : "";
  const list = newestFirst(events, original.length);
  const past = events.filter((e) => e.day <= asOf);
  const options = [...new Map(past.map((e) => [e.day, e])).values()].map((e) => ({ day: e.day, label: `${formatDate(e.day, "bg")}${e.cause.dv ? ` (${shortIssue(e.cause.dv)})` : ""}` }));

  const row = ({ e, diff }: (typeof list)[number]) => {
    const dv = e.cause.dv;
    const issue = dv ? `/akt/${act.slug}/izmenenia/${issueKey(dv)}` : undefined;
    return (
      <li key={`${e.day}-${dv ? issueKey(dv) : ""}`} className="k-room">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 className="font-serif text-item">
            {e.day <= asOf ? <TextLink href={at(e.day)} look="quiet">{t("fromDay", { date: formatDate(e.day, "bg") })}</TextLink> : t("fromDay", { date: formatDate(e.day, "bg") })}
          </h3>
          {e === events[0] ? <Badge>{t("new")}</Badge> : null}
          {e.day > asOf ? <Badge>{t("coming")}</Badge> : null}
        </div>
        <Meta className="mt-1">
          {dv ? issue && !e.first ? <TextLink href={issue}>{shortIssue(dv)}</TextLink> : <span>{joined(shortIssue(dv))}</span> : null}
          <span>{byOf(e.cause, t)}</span>
          {e.cause.ruling ? <span>{e.cause.ruling}</span> : null}
        </Meta>
        {e === events[0] ? (
          original ? <LawQuote small label={self.label} className="mt-3 max-w-[46em] [overflow-wrap:anywhere]">{original}</LawQuote> : <p className="mt-2 text-small">{e.day <= asOf ? <TextLink href={at(e.day)}>{t("seeText")}</TextLink> : null}</p>
        ) : e.first ? null : diff ? (
          <>
            <ul className="mt-1 divide-y divide-rule">{e.parts.slice(0, PARTS).map((p) => <Change key={p.slug} part={p} self={label} />)}</ul>
            {e.parts.length > PARTS ? (
              <Disclosure summary={t("moreParts", { count: e.parts.length - PARTS })}>
                <ul className="divide-y divide-rule">{e.parts.slice(PARTS).map((p) => <Change key={p.slug} part={p} self={label} />)}</ul>
              </Disclosure>
            ) : null}
          </>
        ) : (
          <p className="mt-2 text-small text-ink-2">
            {t("changedParts", { count: e.parts.length })} {issue ? <TextLink href={issue}>{t("whatChanged")}</TextLink> : null}
          </p>
        )}
      </li>
    );
  };

  return (
    <div className="pt-4">
      {rows.length > 1 ? <InForceStrip rows={rows} from={from} to={asOf} /> : null}
      {options.length > 2 ? <ScopedMessages namespaces={["compareVersions"]}><CompareVersions act={act.slug} slug={self.slug} options={options} self={label} /></ScopedMessages> : null}
      {events.length > 1 ? <div className="mt-6"><DiffLegend /></div> : null}
      <Rows ordered testId="versions" className="mt-2">{list.slice(0, OPEN).map(row)}</Rows>
      {list.length > OPEN ? (
        <Disclosure summary={t("olderChanges", { count: list.length - OPEN })}>
          <Rows ordered>{list.slice(OPEN).map(row)}</Rows>
        </Disclosure>
      ) : null}
    </div>
  );
}
