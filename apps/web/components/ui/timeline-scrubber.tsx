// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import { useDay } from "@/components/day";
import { formatDate } from "@/lib/format";
import { axisYears, place } from "@/lib/ui/strip";
import { Button, IconButton, IconLink } from "./button";
import { DateField } from "./date-field";
import { Icon } from "./icon";

export interface TimeStop {
  day: string;
  /** „ДВ, бр. 86/2020“ */
  label: string;
  /** How many provisions it changed: the height of the bar. */
  changed: number;
}

const DAY = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);

/**
 * The act on another day. The bars are the issues of ДВ that changed it, as high as what they
 * changed; the hand stands on the day shown. Drag, click, arrow keys (an issue at a time), the two
 * step buttons, „play“ (from issue to issue), or write a day. The day is in the address (`?den=`,
 * components/day.tsx), so it needs a DayScope above it when the page is static.
 *
 * Without JavaScript the day is sent as it is written (proxy.ts reads it) and the two steps are links.
 */
export function TimelineScrubber({ stops, from, asOf, path, day: shown, title, axis = from }: { /** Oldest first. */ stops: TimeStop[]; /** The first day we know the act's text. */ from: string; asOf: string; /** The page's own path, for the form and the links. */ path: string; /** The day the server drew. */ day?: string; /** The heading while nothing moves, on a page that already says the day beside the text. */ title?: string; /** Where the axis begins, on or before `from`; „от …“ then stands under `from`. */ axis?: string }) {
  const t = useTranslations("ui.time");
  const router = useRouter();
  const ctx = useDay();
  const day = shown ?? (ctx.day || asOf);
  const [pending, start] = useTransition();
  const [drag, setDrag] = useState<string>();
  const [playing, setPlaying] = useState(false);
  const held = useRef(false);
  // the day asked for, until the page shows it: quick steps count from here, not from the old text
  const [aim, setAim] = useState<string>();
  const [seen, setSeen] = useState(day);
  if (seen !== day) {
    setSeen(day);
    if (day === aim || !pending) setAim(undefined);
  }
  const at = drag ?? aim ?? day;

  const days = useMemo(() => [...new Set([from, ...stops.map((s) => s.day), asOf])].filter((d) => d >= from && d <= asOf).sort(), [stops, from, asOf]);
  const byDay = useMemo(() => new Map(stops.map((s) => [s.day, s])), [stops]);
  const prev = days.findLast((d) => d < at);
  const next = days.find((d) => d > at);
  const href = (d: string) => (d === asOf ? path : `${path}?den=${d}`);

  const go = (d: string) => {
    if (d === (aim ?? day)) return;
    setAim(d === day ? undefined : d);
    start(() => {
      if (ctx.asOf) ctx.setDay(d);
      else router.replace(href(d), { scroll: false });
    });
  };

  // from issue to issue; the next step waits until the text of this one is here
  useEffect(() => {
    if (!playing || pending || aim) return;
    const id = window.setTimeout(() => (next ? go(next) : setPlaying(false)), next ? 1100 : 0);
    return () => window.clearTimeout(id);
  });

  const nearest = (d: string) => {
    const x = ms(d);
    return days.reduce((a, b) => (Math.abs(ms(b) - x) < Math.abs(ms(a) - x) ? b : a), days[0]!);
  };
  const max = Math.max(1, ...stops.map((s) => s.changed));
  const last = stops.findLast((s) => s.day <= at);
  const first = Math.round(ms(axis) / DAY);
  const end = Math.round(ms(asOf) / DAY);
  const since = axis < from ? Math.min(66, place(from, axis, asOf)) : undefined;
  // the last year stands at the end by itself; the years under „от 23.12.2021“ give way to it
  const years = axisYears(axis, asOf, 8).filter((y) => y.year < Number(asOf.slice(0, 4)) && (since === undefined || y.at < since - 6 || y.at > since + 36));

  return (
    <div className="k-time" aria-busy={pending || aim !== undefined || undefined}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p className="text-item font-serif" aria-live="polite">
          {title && at === day ? title : at === asOf ? t("today", { day: formatDate(at, "bg") }) : t("on", { day: formatDate(at, "bg") })}
          {last ? <span className="block font-sans text-small font-normal tracking-normal text-ink-2">{t("last", { issue: last.label, count: last.changed })}</span> : null}
        </p>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {prev ? <IconLink icon="left" label={t("prev")} framed href={href(prev)} scroll={false} onClick={(e) => { e.preventDefault(); setPlaying(false); go(prev); }} /> : <IconLink icon="left" label={t("prev")} framed href="" disabled />}
          <IconButton icon={playing ? "pause" : "play"} label={playing ? t("pause") : t("play")} framed onClick={() => { if (!playing && !next) go(days[0]!); setPlaying(!playing); }} />
          {next ? <IconLink icon="right" label={t("next")} framed href={href(next)} scroll={false} onClick={(e) => { e.preventDefault(); setPlaying(false); go(next); }} /> : <IconLink icon="right" label={t("next")} framed href="" disabled />}
          <form
            action={path}
            method="get"
            className="flex max-w-full min-w-0 items-start gap-2"
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const d = String(new FormData(e.currentTarget).get("den") ?? "");
              setPlaying(false);
              if (d) go(d);
            }}
          >
            <DateField hideLabel label={t("field")} name="den" defaultDay={at} min={from} max={asOf} className="w-[10.5rem]" />
            <Button type="submit">{t("show")}</Button>
          </form>
          {at !== asOf ? <Button variant="quiet" className="max-sm:-ml-2.5" onClick={() => { setPlaying(false); go(asOf); }}>{t("back")}</Button> : null}
        </div>
      </div>
      <div className="k-time__plot">
        <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          {stops.map((s) => {
            const h = 8 + 92 * Math.sqrt(s.changed / max);
            const x = place(s.day, axis, asOf) * 10;
            return <rect key={s.day} x={Math.min(996.5, Math.max(0, x - 1.75))} y={100 - h} width="3.5" height={h} data-on={s.day === last?.day ? "now" : s.day > at ? "future" : undefined} />;
          })}
        </svg>
        <span className="k-time__hand" style={{ left: `${place(at, axis, asOf)}%` }} aria-hidden="true" />
        {drag && byDay.get(drag) ? <span className="k-time__bubble" style={{ left: `${Math.min(88, Math.max(12, place(drag, axis, asOf)))}%` }} aria-hidden="true">{byDay.get(drag)!.label}</span> : null}
        <input
          type="range"
          min={first}
          max={end}
          value={Math.round(ms(at) / DAY)}
          aria-label={t("range")}
          aria-valuetext={`${formatDate(at, "bg")}${last ? `, ${last.label}` : ""}`}
          onChange={(e) => {
            setPlaying(false);
            const d = nearest(new Date(Number(e.target.value) * DAY).toISOString().slice(0, 10));
            // while the hand is held the page waits; a screen reader's step goes at once
            if (held.current) setDrag(d);
            else go(d);
          }}
          onPointerDown={() => { held.current = true; }}
          onPointerUp={() => { held.current = false; if (drag) go(drag); setDrag(undefined); }}
          onPointerCancel={() => { held.current = false; setDrag(undefined); }}
          onKeyDown={(e) => {
            const to = e.key === "ArrowLeft" || e.key === "ArrowDown" ? prev : e.key === "ArrowRight" || e.key === "ArrowUp" ? next : e.key === "Home" ? days[0] : e.key === "End" ? asOf : undefined;
            if (!["ArrowLeft", "ArrowDown", "ArrowRight", "ArrowUp", "Home", "End", "PageUp", "PageDown"].includes(e.key)) return;
            e.preventDefault();
            setPlaying(false);
            if (to) go(to);
          }}
        />
      </div>
      <div className="k-time__years" aria-hidden="true">
        {years.map((y, i) => <span key={y.year} data-minor={i % 2 ? "" : undefined} style={{ left: `${y.at}%` }}>{y.year}</span>)}
        {since === undefined ? null : <span className="font-semibold" style={{ left: `${since}%`, translate: "0 0" }}>{t("since", { day: formatDate(from, "bg") })}</span>}
        <span style={{ left: "100%" }}>{asOf.slice(0, 4)}</span>
      </div>
      <p className="mt-1 flex items-center gap-2 text-small text-ink-2">
        <Icon name="info" />
        {t("legend")}
      </p>
    </div>
  );
}
