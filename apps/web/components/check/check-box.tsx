// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type MouseEvent } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { DateField } from "@/components/ui/date-field";
import { FieldError, SearchInput } from "@/components/ui/field";
import { ChipLink } from "@/components/ui/navigation";
import { Notice } from "@/components/ui/notice";
import { Busy, SkeletonBlock } from "@/components/ui/states";
import { formatDate, localePath } from "@/lib/format";
import type { CheckResult } from "@/lib/legal/check";
import { looksLikeDocument, MAX_CITATION_CHARS } from "@/lib/legal/document-guard";
import { isIsoDate } from "@/lib/legal/timeline";
import type { Lang } from "@/lib/trust";
import { CheckResultView, checkHref, useAnswerText } from "./check-result";
import { decreeDraft } from "./decree-draft";
import { useAsk } from "./use-ask";

interface Props {
  lang: Lang;
  demo: boolean;
  /** The data's day: a check without a day runs on it. */
  asOf: string;
  /** What the address asks for, and the server's answer to it: also the page without JavaScript. */
  initialQuery?: string;
  initialDate?: string;
  initialResult?: CheckResult;
  /** Citations of acts we check, one tap each. */
  examples: string[];
  /** Short names of the acts most often meant, for a citation without one. */
  acts: string[];
}

/** The headline of the answer, or the box that says what is missing. */
const focusAnswer = (box: HTMLElement | null) => (box?.querySelector<HTMLElement>("h2") ?? box)?.focus();

/** After the last key press; Enter does not wait. */
const TYPING_MS = 300;

/**
 * One citation, one day, one answer. A plain GET form that works without JavaScript; with it the
 * answer comes while typing, and the address follows it. What is typed here goes to the server and
 * into the address, so a pasted document is stopped before either (lib/legal/document-guard.ts).
 */
export function CheckBox({ lang, demo, asOf, initialQuery = "", initialDate = "", initialResult, examples, acts }: Props) {
  const t = useTranslations("check");
  const say = useAnswerText(lang);
  const [query, setQuery] = useState(initialQuery);
  const [date, setDate] = useState(initialDate);
  /** The field holds something that is not a day yet: nothing is asked until it is one. */
  const [halfDay, setHalfDay] = useState(false);
  const [result, setResult] = useState<CheckResult | undefined>(initialResult?.type === "empty" ? undefined : initialResult);
  const [isDocument, setDocument] = useState(false);
  const [missing, setMissing] = useState(false);
  /** The question that was last sent, and whether its answer takes the focus. */
  const asked = useRef({ q: initialQuery.trim(), d: initialDate, focus: false });
  const field = useRef<HTMLInputElement>(null);
  const answer = useRef<HTMLDivElement>(null);
  const [toFocus, setToFocus] = useState(0);

  const { pending, slow, failure, ask, retry, cancel, busy } = useAsk<{ result: CheckResult }>((body) => {
    const { q, d, focus } = asked.current;
    setResult(body.result);
    address(q, d);
    if (focus) setToFocus((n) => n + 1);
  });

  useEffect(() => {
    if (toFocus) focusAnswer(answer.current);
  }, [toFocus]);

  /** Lets go of the answer and of a question on its way: neither belongs to what is in the field now. */
  const clear = useCallback(() => {
    cancel();
    asked.current = { q: "", d: "", focus: false };
    setResult(undefined);
  }, [cancel]);

  const run = useCallback(
    (text: string, d: string, submitted: boolean) => {
      const q = text.trim();
      if (looksLikeDocument(text)) {
        decreeDraft.put(text);
        clear();
        setDocument(true);
        return;
      }
      if (!q) {
        clear();
        address("", d);
        return;
      }
      const same = asked.current.q === q && asked.current.d === d;
      if (same && busy()) {
        asked.current.focus ||= submitted;
        return;
      }
      if (same && result && !failure) {
        if (submitted) focusAnswer(answer.current);
        return;
      }
      // the same question that just failed: only the button asks it again
      if (same && failure && !submitted) return;
      asked.current = { q, d, focus: submitted };
      // what was shown before the failure must not come back under the next question
      if (failure) setResult(undefined);
      ask({ url: `/api/v1/check?${new URLSearchParams({ q, ...(d ? { date: d } : {}) })}` }, submitted);
    },
    [ask, busy, clear, failure, result],
  );

  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    if (halfDay) return;
    const id = window.setTimeout(() => latest.current(query, date, false), TYPING_MS);
    return () => window.clearTimeout(id);
  }, [query, date, halfDay]);

  function change(value: string) {
    setQuery(value);
    setDocument(false);
    setMissing(false);
    if (looksLikeDocument(value)) run(value, date, false);
  }

  // before the browser joins the lines and cuts the text to the field's length
  function paste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text");
    if (!looksLikeDocument(text)) return;
    e.preventDefault();
    setQuery("");
    run(text, date, true);
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isDocument) return;
    if (!query.trim()) {
      setMissing(true);
      field.current?.focus();
      return;
    }
    run(query, date, true);
  }

  /** Links to another check (examples, a day, an act) answer in place; without JavaScript, or in a new tab, they are links. */
  function follow(e: MouseEvent<HTMLDivElement>) {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest?.("a");
    if (!a || a.pathname !== localePath(lang, "/proveri")) return;
    const p = new URLSearchParams(a.search);
    const q = p.get("q");
    if (!q) return;
    e.preventDefault();
    const d = p.get("den") ?? "";
    setQuery(q);
    setDate(d);
    setHalfDay(false);
    setDocument(false);
    setMissing(false);
    run(q, d, true);
  }

  const chips = examples.map((x) => <ChipLink key={x} href={checkHref(x)}>{x}</ChipLink>);
  const shown = failure || isDocument ? undefined : result;
  const wrongDay = shown?.type === "bad-date";

  return (
    <div onClickCapture={follow}>
      <form action={localePath(lang, "/proveri")} method="get" onSubmit={submit} role="search" aria-label={t("pageTitle")} className="max-w-[48rem]">
        <SearchInput
          ref={field}
          big
          label={t("label")}
          name="q"
          value={query}
          onChange={(e) => change(e.target.value)}
          onPaste={paste}
          placeholder={t("placeholder")}
          maxLength={MAX_CITATION_CHARS}
          aria-invalid={missing || undefined}
          aria-describedby={missing ? "check-missing" : undefined}
        />
        {missing ? <FieldError id="check-missing">{t("required")}</FieldError> : null}
        <div className="mt-4 flex flex-wrap items-start gap-x-4 gap-y-4">
          <DateField
            label={t("dateLabel")}
            hint={isIsoDate(date) ? t("dateSet", { date: formatDate(date, lang) }) : t("dateHint", { date: formatDate(asOf, lang) })}
            error={wrongDay && !halfDay ? t("badDate") : undefined}
            name="den"
            day={date}
            max={asOf}
            onDay={(d) => {
              setHalfDay(d === undefined);
              if (d !== undefined) setDate(d);
            }}
            className="w-[17rem] max-w-full"
          />
          <Button type="submit" variant="primary" state={pending && !failure ? "pending" : "idle"} stateLabel={slow ? t("slow") : t("checking")} className="min-w-[11rem] max-sm:w-full sm:mt-[1.75rem]">
            {t("submit")}
          </Button>
        </div>
      </form>

      {/* one sentence, whatever the answer is made of */}
      <p role="status" className="sr-only">{pending ? t("checking") : say(shown)}</p>

      <div ref={answer} tabIndex={-1} className="mt-8 scroll-mt-24 outline-none">
        {isDocument ? (
          <Notice tone="info" title={t("document")}>
            <p>{t("documentDetail")}</p>
            <div className="mt-3"><ButtonLink href="/proveri/np" variant="primary">{t("documentOpen")}</ButtonLink></div>
          </Notice>
        ) : failure ? (
          <ErrorState reason={failure.reason} retryAfter={failure.retryAfter} onRetry={retry} busy={pending} />
        ) : shown && !wrongDay ? (
          <Busy on={pending}>
            <CheckResultView result={shown} lang={lang} demo={demo} acts={acts} examples={chips} day={date} />
          </Busy>
        ) : pending ? (
          <SkeletonBlock count={5} label={t("checking")} />
        ) : (
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-small text-ink-2">{t("examples")}</span>
            {chips}
          </div>
        )}
      </div>
    </div>
  );
}

/** The address of what is shown, for copying and for „Назад“. Only on the page of the check itself. */
function address(q: string, d: string) {
  const url = new URL(window.location.href);
  if (!url.pathname.endsWith("/proveri")) return;
  for (const [k, v] of [["q", q], ["den", d]] as const) {
    if (v) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
  }
  if (url.href !== window.location.href) window.history.replaceState(null, "", url);
}
