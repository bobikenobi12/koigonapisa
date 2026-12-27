// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import { isOnline } from "@/lib/api-client";
import { LAWYER_VERDICTS, REASONS, parseLawyerForm, type LawyerErrors, type LawyerVerdict } from "@/lib/lawyer";
import { browserStores, clearDraft, loadDraft, saveDraft, toForm, valuesOf, type LawyerValues } from "@/lib/lawyer-draft";
import { MoreFields, NoteField, ReasonFields } from "./answer-fields";
import { BUTTON, SECONDARY, focusOn } from "./form-parts";
import { useOutbox } from "./outbox";
import { useStanding } from "./standing";

export interface QuickProps {
  finding: string;
  /** „чл. 5 от ЗЗП“. */
  label: string;
  /** This page's own address, with the lawyer's choice in it. */
  href: string;
  /** The problems after this one, the unanswered first: the first one not answered here meanwhile is next. */
  upcoming: { id: string; href: string }[];
  /** Where the last one leads. */
  endHref: string;
  /** Both sides of a dispute are on the page. */
  seen: boolean;
  /** This lawyer's answer to it, if any: „да, не работи“ with its date. */
  mine?: { verdict: LawyerVerdict; date?: string };
}

/** A second click of a double click, or a key held a moment too long, must not answer the next problem. */
const SETTLE_MS = 500;
const TOLD_KEY = "kn-no-conflict";
const KEYS_KEY = "kn-keys-off";

const stored = (s: "local" | "session", key: string): boolean => {
  try {
    return Boolean(browserStores()[s]?.getItem(key));
  } catch {
    return false;
  }
};
const store = (s: "local" | "session", key: string, on: boolean) => {
  try {
    if (on) browserStores()[s]?.setItem(key, "1");
    else browserStores()[s]?.removeItem(key);
  } catch {
    // blocked: asked again on the next page
  }
};

/**
 * One tap for a signed-in lawyer: „Да, не работи“ or „Не мога да преценя“ is the whole answer, and
 * the next problem opens at once (outbox.tsx sends it). „Не, работи“ asks one thing more: what we
 * got wrong. Keys 1, 2, 3 do the same, and can be turned off (WCAG 2.1.4).
 */
export function QuickAnswer({ finding, label, href, upcoming, endHref, seen, mine }: QuickProps) {
  const t = useTranslations("lawyers");
  const router = useRouter();
  const outbox = useOutbox();
  const standing = useStanding();
  const here = outbox.box.find((i) => i.finding === finding && outbox.given.includes(finding));
  const next = upcoming.find((u) => !outbox.given.includes(u.id))?.href ?? endHref;

  const [values, setValues] = useState<LawyerValues>({});
  const [errors, setErrors] = useState<LawyerErrors>({});
  const [version, setVersion] = useState(0);
  const [again, setAgain] = useState(false);
  const [told, setTold] = useState(true);
  const [keysOff, setKeysOff] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const since = useRef(0);
  const picking = values.verdict === "dispute";
  const answered = (here || mine) && !again;

  useEffect(() => {
    since.current = Date.now();
    queueMicrotask(() => {
      setTold(stored("session", TOLD_KEY));
      setKeysOff(stored("local", KEYS_KEY));
      const draft = loadDraft(finding, browserStores());
      if (draft) {
        // only a dispute is ever half-way; the other two are whole at a tap
        setValues({ ...draft.values, verdict: draft.values.verdict === "dispute" ? "dispute" : undefined });
        setVersion((v) => v + 1);
      }
    });
  }, [finding]);

  // came here from an answer: the reading starts at the new claim
  const first = useRef(outbox.given.length > 0);
  useEffect(() => {
    if (first.current) focusOn(document.getElementById("problem"), "nearest");
  }, []);

  const read = (): LawyerValues => (form.current ? valuesOf(new FormData(form.current)) : {});

  const answer = (verdict: LawyerVerdict) => {
    if (Date.now() - since.current < SETTLE_MS) return;
    const typed = { ...read(), verdict };
    if (verdict === "dispute" && !picking) {
      setValues(typed);
      setErrors({});
      requestAnimationFrame(() => focusOn(document.getElementById(`reason-${REASONS[0]}`), "nearest"));
      return;
    }
    const full = { ...typed, reason: verdict === "dispute" ? typed.reason : undefined };
    const checked = parseLawyerForm(toForm(full, false, { finding }), false);
    if (!checked.ok) {
      setErrors(checked.errors);
      focusOn(document.getElementById(checked.errors.reason ? `reason-${REASONS[0]}` : "note"));
      return;
    }
    outbox.answer({ finding, label, href, values: full, seen });
    clearDraft(finding, browserStores());
    store("session", TOLD_KEY, true);
    // without a connection the next page would be the browser's own error: stay, the answer is kept
    if (isOnline()) router.push(next);
  };

  // the latest closure for the one listener
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKey.current = (e) => {
      if (answered || keysOff || e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement;
      if (el.closest?.("textarea, select, [contenteditable], dialog, [role=dialog], input:not([type=radio]):not([type=checkbox])") || document.querySelector("dialog[open], [role=dialog]")) return;
      if (picking && e.key === "Escape") {
        setValues({ ...read(), verdict: undefined });
        return;
      }
      const n = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : -1;
      if (picking && REASONS[n]) {
        e.preventDefault();
        const radio = document.getElementById(`reason-${REASONS[n]}`) as HTMLInputElement | null;
        radio?.click();
        focusOn(radio, "nearest");
      } else if (!picking && LAWYER_VERDICTS[n]) {
        e.preventDefault();
        answer(LAWYER_VERDICTS[n]);
      }
    };
  });
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey.current(e);
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  }, []);

  if (answered) {
    const verdict = here?.values.verdict ?? mine!.verdict;
    return (
      <div className="space-y-4">
        <p role="status">
          {here || !mine?.date ? t("mine", { answer: t(`verdict.${verdict}`) }) : t("mineOn", { answer: t(`verdict.${verdict}`), date: mine.date })} {standing(here?.standing)}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Link href={next} className={BUTTON}>{t("next")}</Link>
          <button type="button" onClick={() => setAgain(true)} className={SECONDARY}>{t("change")}</button>
        </div>
      </div>
    );
  }

  return (
    <form
      ref={form}
      key={version}
      action={() => {}}
      onSubmit={(e) => {
        e.preventDefault();
        // Enter in a field before an answer is chosen sends nothing
        if (picking) answer("dispute");
      }}
      onChange={(e) => {
        const now = { ...read(), verdict: values.verdict };
        const { [(e.target as unknown as HTMLInputElement).name as keyof LawyerErrors]: _fixed, ...rest } = errors;
        void _fixed;
        setErrors(rest);
        setValues(now);
        saveDraft(finding, { values: now }, browserStores());
      }}
      className="space-y-5"
      noValidate
    >
      <div role="group" aria-labelledby="answer" className="flex flex-wrap gap-2">
        {LAWYER_VERDICTS.map((v, i) => (
          <button
            key={v}
            id={`verdict-${v}`}
            type="button"
            onClick={() => answer(v)}
            aria-expanded={v === "dispute" ? picking : undefined}
            aria-keyshortcuts={keysOff || picking ? undefined : String(i + 1)}
            className={v === "confirm" ? BUTTON : "ui-btn ui-btn--secondary ui-btn--lg"}
          >
            {t(`verdict.${v}`)}
            {keysOff || picking ? null : <kbd aria-hidden="true" className="ml-2 font-mono text-[12px] opacity-60">{i + 1}</kbd>}
          </button>
        ))}
      </div>
      {picking ? (
        <div className="space-y-5">
          <ReasonFields values={values} errors={errors} keys={!keysOff} />
          <NoteField values={values} errors={errors} asked={values.reason === "other"} />
          <button type="submit" className={BUTTON}>{t("submit")}</button>
        </div>
      ) : null}
      {told ? null : <p className="text-[13px] text-text-secondary">{t("noConflict")}</p>}
      <MoreFields values={values} errors={errors} note={!picking} />
      <p className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-text-secondary">
        {/* fetched ahead, so the next problem is there at the tap */}
        <Link href={next} prefetch className="mc-link">{t("skip")}</Link>
        <label className="hidden cursor-pointer items-center gap-2 [@media(hover:hover)]:flex">
          <input
            type="checkbox"
            checked={!keysOff}
            onChange={(e) => {
              setKeysOff(!e.target.checked);
              store("local", KEYS_KEY, !e.target.checked);
            }}
            className="accent-[var(--ink)]"
          />
          {t("keys")}
        </label>
      </p>
    </form>
  );
}

/** „3 от 12 в ЗДвП“: counts the answers still on their way too. */
export function Progress({ done, total, known, finding, scope }: { done: number; total: number; known: string[]; finding: string; scope?: string }) {
  const t = useTranslations("lawyers");
  const { given } = useOutbox();
  const more = given.filter((id) => !known.includes(id)).length;
  const answered = known.includes(finding) || given.includes(finding);
  const n = Math.min(total, done + more + (answered ? 0 : 1));
  return <span className="tabular">{scope ? t("positionIn", { n, total, scope }) : t("position", { n, total })}</span>;
}
