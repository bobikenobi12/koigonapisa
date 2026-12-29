// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { compareOn } from "@/lib/provision-history";
import { Button } from "../ui/button";
import { Label } from "./label";
import { ErrorState, reasonOf } from "../ui/error-state";
import { Field, Select } from "../ui/field";
import { SkeletonBlock } from "../ui/states";
import { under } from "./words";
import { WordDiff } from "../ui/word-diff";

type Answer = ReturnType<typeof compareOn>;
type Shown = { at: "idle" | "loading" } | { at: "ready"; answer: Answer } | ({ at: "error" } & ReturnType<typeof reasonOf>);

const HASH = /^#sravni=(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})$/;

/**
 * Any two of the days the provision changed on, word by word. The choice is kept in the address
 * after #, so that it can be sent; the page itself stays one cached copy. Without JavaScript the
 * form opens the page of changes between the two days, for this provision.
 */
export function CompareVersions({ act, slug, options, self }: { act: string; slug: string; /** Oldest first. */ options: { day: string; label: string }[]; /** The provision's own label, left out before its parts. */ self: string }) {
  const t = useTranslations("compareVersions");
  const [from, setFrom] = useState(options[0]!.day);
  const [to, setTo] = useState(options.at(-1)!.day);
  const [shown, setShown] = useState<Shown>({ at: "idle" });
  const asked = useRef<AbortController | null>(null);
  const box = useRef<HTMLFormElement>(null);

  const ask = useCallback(
    async (a: string, b: string) => {
      asked.current?.abort();
      const mine = new AbortController();
      asked.current = mine;
      setShown({ at: "loading" });
      try {
        const r = await fetch(`/api/versii?${new URLSearchParams({ akt: act, tekst: slug, ot: a, do: b })}`, { signal: AbortSignal.any([mine.signal, AbortSignal.timeout(15_000)]) });
        if (!r.ok) throw r;
        const answer = (await r.json()) as Answer;
        if (!mine.signal.aborted) setShown({ at: "ready", answer });
      } catch (e) {
        if (!mine.signal.aborted) setShown({ at: "error", ...reasonOf(e) });
      }
    },
    [act, slug],
  );

  // a link to a comparison
  useEffect(() => {
    const m = HASH.exec(window.location.hash);
    if (!m || !options.some((o) => o.day === m[1]) || !options.some((o) => o.day === m[2])) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is only known in the browser
    setFrom(m[1]!);
    setTo(m[2]!);
    void ask(m[1]!, m[2]!);
    box.current?.scrollIntoView({ block: "start" });
  }, [ask, options]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (shown.at === "loading") return;
    window.history.replaceState(window.history.state, "", `#sravni=${from},${to}`);
    void ask(from, to);
  };
  const choice = (o: (typeof options)[number]) => <option key={o.day} value={o.day}>{o.label}</option>;
  const part = (label: string) => <Label label={under(label, self)} />;

  return (
    <div className="mt-6" data-testid="compare">
      <form ref={box} action={`/akt/${act}/izmenenia/mezhdu`} method="get" onSubmit={submit} className="flex scroll-mt-24 flex-wrap items-end gap-x-4 gap-y-3">
        <input type="hidden" name="tekst" value={slug} />
        <Field label={t("from")} className="min-w-0 max-sm:w-full">{(ids) => <Select {...ids} name="ot" value={from} onChange={(e) => setFrom(e.target.value)}>{options.map(choice)}</Select>}</Field>
        <Field label={t("to")} className="min-w-0 max-sm:w-full">{(ids) => <Select {...ids} name="do" value={to} onChange={(e) => setTo(e.target.value)}>{options.map(choice)}</Select>}</Field>
        <Button type="submit" state={shown.at === "loading" ? "pending" : "idle"} stateLabel={t("pending")}>{t("show")}</Button>
      </form>
      <div aria-live="polite" className={shown.at === "idle" ? undefined : "mt-4 border-l-4 border-rule pl-4"}>
        {shown.at === "loading" ? <SkeletonBlock count={4} /> : null}
        {shown.at === "error" ? <ErrorState inline reason={shown.reason} retryAfter={shown.retryAfter} onRetry={() => void ask(from, to)} /> : null}
        {shown.at === "ready" ? (
          <div data-testid="compare-answer" className="grid gap-4">
            {shown.answer.changed.length ? (
              shown.answer.changed.map((c) => (
                <div key={c.slug} className="k-room">
                  {c.label === self ? null : <p className="text-small font-semibold">{part(c.label)}</p>}
                  <WordDiff blocks={c.blocks ?? [{ runs: c.runs ?? [] }]} label={c.label} small className="max-w-[46em] [overflow-wrap:anywhere]" />
                </div>
              ))
            ) : (
              <p>{t("same")}</p>
            )}
            {shown.answer.changed.length && shown.answer.same.length ? <p className="text-small text-ink-2">{t("unchanged", { count: shown.answer.same.length })}</p> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
