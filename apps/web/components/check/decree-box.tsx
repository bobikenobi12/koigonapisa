// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { DateField } from "@/components/ui/date-field";
import { Field } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { Notice } from "@/components/ui/notice";
import { Busy, EmptyState, SkeletonBlock } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { FILE_TYPES, fileText, MAX_FILE_BYTES, type FileText } from "@/lib/file-text";
import { formatDate } from "@/lib/format";
import type { ActName } from "@/lib/legal/citation";
import { findDates, MAX_DECREE_CHARS, normaliseDecree, readDecree, violationDate, type DecreeReading, type DecreeResult } from "@/lib/legal/decree";
import { decreeFragment, readDecreeFragment } from "@/lib/legal/permalink";
import { isIsoDate } from "@/lib/legal/timeline";
import type { Lang } from "@/lib/trust";
import { decreeDraft } from "./decree-draft";
import { decreeQuestion } from "./decree-question";
import { DecreeResultView, UnreadList } from "./decree-result";
import { useAsk } from "./use-ask";

const never = () => () => {};

/** The same citations, in any order and number: is a link the check of the text in the field? */
const cites = (r: DecreeReading) => [...new Set(r.citations.map((c) => JSON.stringify([c.path, c.act ?? c.actText])))].sort().join();

/** What was asked: what the reader changes afterwards makes the answer old. */
interface Asked {
  reading: DecreeReading;
  text: string;
  date: string;
  /** From a link: there is no text. */
  linked: boolean;
}

/**
 * A whole penalty decree. It is read here, in the browser: only the citations and the dates go to
 * /api/v1/check-decree, never a word of the text (it holds names, an ЕГН, addresses). The form cannot
 * send itself either: the button wakes up with JavaScript and method="dialog" outside a <dialog>
 * does nothing. Tested in e2e/tests/check.spec.ts. Do not merge this field with the citation's.
 */
export function DecreeBox({ lang, demo, acts, covered, notes }: { lang: Lang; demo: boolean; acts: ActName[]; covered: number; /** The notes under the rows, with their terms explained on the server. */ notes: { later: ReactNode; coverage: ReactNode } }) {
  const t = useTranslations("decree");
  const awake = useSyncExternalStore(never, () => true, () => false);
  const [text, setText] = useState(() => decreeDraft.get());
  const [date, setDate] = useState("");
  const [empty, setEmpty] = useState(false);
  const [link, setLink] = useState<DecreeReading | "broken" | undefined>();
  const [answer, setAnswer] = useState<{ result: DecreeResult; asked: Asked } | undefined>();
  const [file, setFile] = useState<FileText | "reading" | undefined>();
  /** The last file chosen: a slow one must not write over the next. */
  const chosen = useRef<File | undefined>(undefined);
  const asked = useRef<Asked | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const day = useRef<HTMLInputElement>(null);
  const out = useRef<HTMLDivElement>(null);

  const { pending, slow, failure, ask, retry, cancel, busy } = useAsk<{ result: DecreeResult }>(({ result: r }) => {
    const a = asked.current!;
    // the server never saw the words around the dates, nor what we could not read
    const own = { dates: a.reading.dates, unread: a.reading.unread };
    const result = r.type === "decree" || r.type === "no-citations" ? { ...r, ...own } : r;
    setAnswer({ result, asked: a });
    if (result.type === "decree") window.history.replaceState(null, "", `#${decreeFragment(result)}`);
  });

  function check(reading: DecreeReading, d: string, source: { text: string; linked: boolean }) {
    if (busy()) return;
    if (failure) setAnswer(undefined);
    asked.current = { reading, date: d, ...source };
    // the address must not stay with an older check if this one fails
    if (!source.linked && window.location.hash) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    ask(decreeQuestion(reading, d));
  }

  const latest = useRef(check);
  useEffect(() => {
    latest.current = check;
  });

  // a link to a check (#np=…) holds the citations and the dates: run it, now and when it changes
  useEffect(() => {
    const open = (arrived: boolean) => {
      if (!window.location.hash.startsWith("#np=")) return;
      const found = readDecreeFragment(window.location.hash);
      if (!found) {
        setLink("broken");
        return;
      }
      const d = found.date ?? "";
      setDate(d);
      // back from the report: the text is still in the field
      const kept = arrived ? decreeDraft.get() : "";
      const own = kept ? readDecree(kept, acts) : null;
      if (own && cites(own) === cites(found.reading)) {
        latest.current(own, d, { text: kept, linked: false });
        return;
      }
      setLink(found.reading);
      latest.current(found.reading, d, { text: decreeDraft.get(), linked: true });
    };
    const id = window.setTimeout(() => open(true));
    const changed = () => {
      cancel();
      open(false);
    };
    window.addEventListener("hashchange", changed);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("hashchange", changed);
    };
  }, [acts, cancel]);

  useEffect(() => {
    if (answer) (out.current?.querySelector<HTMLElement>("h2") ?? out.current)?.focus();
  }, [answer]);

  function submit(d: string) {
    // „Проверете отново“ stands outside the form: a day that is not one is said under its field
    if (day.current && day.current.value.trim() && !day.current.checkValidity()) return;
    // the field itself: what was pasted before the page woke up is only there
    const value = area.current?.value ?? "";
    decreeDraft.put(value);
    setText(value);
    const reading = readDecree(value, acts);
    if (reading) {
      setLink(undefined);
      check(reading, d, { text: value, linked: false });
    } else if (link && link !== "broken") {
      check(link, d, { text: value, linked: true });
    } else {
      setEmpty(true);
      area.current?.focus();
    }
  }

  /** The file is read here and its text put in the field, where it can be seen and corrected before the check. */
  async function openFile(f: File | undefined) {
    chosen.current = f;
    setFile(f ? "reading" : undefined);
    if (!f) return;
    const got = await fileText(f);
    if (chosen.current !== f) return;
    setFile(got);
    if ("problem" in got || !area.current) return;
    area.current.value = got.text;
    decreeDraft.put(got.text);
    setText(got.text);
    setEmpty(false);
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submit(date);
  }

  function changeDate(d: string) {
    setDate(d);
    day.current?.focus();
    day.current?.scrollIntoView({ block: "center" });
  }

  const settled = useDeferredValue(text);
  const seen = useMemo(() => (settled.trim() ? violationDate(findDates(normaliseDecree(settled.slice(0, MAX_DECREE_CHARS)))) : undefined), [settled]);

  const shown = failure ? undefined : answer;
  const stale = shown && !pending ? (shown.asked.text !== text ? "staleText" : shown.asked.date !== date ? "staleDate" : undefined) : undefined;
  const over = text.length > MAX_DECREE_CHARS;
  const wrongDay = shown?.result.type === "bad-date" && !stale;

  return (
    <div>
      <form id="np-form" method="dialog" onSubmit={onSubmit} aria-label={t("title")} className="max-w-[48rem] print:hidden">
        {link === "broken" ? <Notice tone="warning" className="mb-5">{t("brokenLink")}</Notice> : null}
        {link && link !== "broken" ? <Notice className="mb-5">{t("fromLink")}</Notice> : null}
        <Field label={t("label")} hint={t("privacy")} error={empty ? t("empty") : undefined}>
          {(ids) => (
            // no maxLength: a longer decree is not refused, its first part is checked
            <Textarea
              {...ids}
              ref={area}
              name="text"
              defaultValue={text}
              onChange={(e) => {
                decreeDraft.put(e.target.value);
                setText(e.target.value);
                setEmpty(false);
              }}
              placeholder={t("placeholder")}
              rows={9}
              spellCheck={false}
              autoComplete="off"
              className="resize-y"
            />
          )}
        </Field>
        <p className="mt-1 text-tiny text-ink-3">{t("limit", { count: text.length, max: MAX_DECREE_CHARS })}</p>
        {/* no name: the field is not part of anything that is sent */}
        <FileField button={t("file")} empty={t("fileTypes")} accept={FILE_TYPES} aria-label={t("file")} disabled={!awake} onFile={(f) => void openFile(f)} className="mt-3 max-w-[30rem]" />
        <p className="mt-1 text-small text-ink-2">{t("fileStays")}</p>
        <div role="status">
          {file === "reading" ? <p className="mt-2 text-small">{t("fileReading")}</p> : null}
          {file && file !== "reading" && "problem" in file ? <Notice tone="warning" className="mt-3">{t(`fileProblem.${file.problem}`, { max: MAX_FILE_BYTES / 1_000_000 })}</Notice> : null}
          {file && file !== "reading" && "text" in file && file.unreadPages ? <Notice tone="warning" className="mt-3">{t("filePages", { count: file.unreadPages })}</Notice> : null}
        </div>
        <div role="status">{over ? <Notice tone="warning" className="mt-3">{t("tooLong", { count: text.length, max: MAX_DECREE_CHARS })}</Notice> : null}</div>
        <div className="mt-5 grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,24rem)_max-content] sm:gap-x-4">
          <DateField
            label={t("dateLabel")}
            hint={isIsoDate(date) ? t("dateSet", { date: formatDate(date, lang) }) : seen ? t("dateSeen", { date: formatDate(seen, lang) }) : t("dateHint")}
            error={wrongDay ? t("badDate") : undefined}
            name="date"
            day={date}
            inputRef={day}
            onDay={(d) => {
              if (d !== undefined) setDate(d);
            }}
          />
          <Button type="submit" variant="primary" disabled={!awake} state={pending && !failure ? "pending" : "idle"} stateLabel={slow ? t("slow") : t("checking")} className="min-w-[11rem] max-sm:w-full sm:mt-[1.75rem]">
            {t("submit")}
          </Button>
        </div>
      </form>

      <div ref={out} tabIndex={-1} className="mt-8 scroll-mt-24 outline-none empty:hidden">
        {failure ? (
          <ErrorState reason={failure.reason} retryAfter={failure.retryAfter} onRetry={retry} busy={pending} />
        ) : shown && !wrongDay ? (
          <Busy on={pending}>
            {stale ? (
              <Notice tone="warning" className="mb-6">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
                  <span>{t(stale)}</span>
                  <Button size="sm" icon="refresh" onClick={() => submit(date)}>{t("recheck")}</Button>
                </div>
              </Notice>
            ) : null}
            {shown.result.type === "decree" ? (
              <DecreeResultView result={shown.result} lang={lang} demo={demo} covered={covered} notes={notes} linked={shown.asked.linked} stale={Boolean(stale)} onChangeDate={changeDate} onDate={(d) => {
                setDate(d);
                submit(d);
              }} />
            ) : shown.result.type === "no-citations" ? (
              <EmptyState title={t("noCitations")}>
                <p>{t("noCitationsDetail")}</p>
                <UnreadList unread={shown.result.unread.map((u) => u.raw)} />
              </EmptyState>
            ) : null}
          </Busy>
        ) : pending ? (
          <SkeletonBlock shape="rows" count={3} label={t("checking")} />
        ) : null}
      </div>
    </div>
  );
}
