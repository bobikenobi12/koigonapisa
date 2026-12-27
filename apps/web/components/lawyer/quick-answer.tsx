// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Kbd } from "@/components/ui/a11y";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { Link } from "@/i18n/navigation";
import { isOnline } from "@/lib/api-client";
import { LAWYER_VERDICTS, REASONS, parseLawyerForm, type LawyerErrors, type LawyerVerdict } from "@/lib/lawyer";
import { browserStores, clearDraft, loadDraft, saveDraft, toForm, valuesOf, type LawyerValues } from "@/lib/lawyer-draft";
import { KEY_HINT, MoreFields, NoteField, ReasonFields } from "./answer-fields";
import { focusOn } from "./form-parts";
import { useOutbox } from "./outbox";
import { useStanding } from "./standing";
import { useDock } from "./use-dock";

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
 * One tap for a signed-in lawyer: „Препратката не работи“ or „Не мога да преценя“ is the whole answer, and
 * the next problem opens at once (outbox.tsx sends it). „Препратката работи“ asks one thing more: what we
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
  const dock = useDock(!answered && !picking);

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
      <div className="grid grid-cols-1 gap-4">
        <p role="status" className="flex items-start gap-2">
          <Icon name="check" className="mt-1 text-blue" />
          <span>
            {here || !mine?.date ? t("mine", { answer: t(`verdict.${verdict}`) }) : t("mineOn", { answer: t(`verdict.${verdict}`), date: mine.date })} {standing(here?.standing)}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <ButtonLink variant="primary" size="lg" href={next}>{t("next")}</ButtonLink>
          <Button size="lg" onClick={() => setAgain(true)}>{t("change")}</Button>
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
      className="grid grid-cols-1 gap-4"
      noValidate
    >
      {/* on a phone the three answers stay under the thumb while the texts are read; `--dock-h` keeps the page clear of them */}
      <div
        ref={dock}
        role="group"
        aria-labelledby="answer"
        className={picking ? "grid grid-cols-1 gap-2" : "grid grid-cols-1 gap-2 max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-bar max-sm:grid-cols-3 max-[23.75rem]:grid-cols-2 max-[23.75rem]:[&>:last-child]:col-span-2 max-sm:border-t max-sm:border-ink max-sm:bg-paper max-sm:px-3 max-sm:pt-2.5 max-sm:pb-[calc(0.625rem+env(safe-area-inset-bottom))]"}
      >
        {picking ? null : <p aria-hidden="true" className="col-span-full text-center text-small text-ink-2 sm:hidden">{t("question")}</p>}
        {LAWYER_VERDICTS.map((v, i) => (
          <Button
            key={v}
            id={`verdict-${v}`}
            size="lg"
            variant={(picking ? v === "dispute" : v === "confirm") ? "primary" : "secondary"}
            onClick={() => answer(v)}
            aria-expanded={v === "dispute" ? picking : undefined}
            aria-keyshortcuts={keysOff || picking ? undefined : String(i + 1)}
            className={picking ? undefined : "max-sm:px-1.5 max-sm:text-small"}
          >
            {t(`verdict.${v}`)}
            {keysOff || picking ? null : <span className={`ml-2 ${KEY_HINT}`} aria-hidden="true"><Kbd>{i + 1}</Kbd></span>}
          </Button>
        ))}
      </div>
      {picking ? (
        <div className="grid grid-cols-1 gap-4">
          <ReasonFields values={values} errors={errors} keys={!keysOff} />
          <NoteField values={values} errors={errors} asked={values.reason === "other"} />
          <div><Button type="submit" variant="primary" size="lg">{t("submit")}</Button></div>
        </div>
      ) : null}
      {told ? null : <p className="text-small text-ink-2">{t("noConflict")}</p>}
      <MoreFields values={values} errors={errors} note={!picking} />
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 border-t border-rule pt-2">
        {/* fetched ahead, so the next problem is there at the tap */}
        <Link href={next} prefetch className="inline-flex min-h-11 items-center font-semibold text-blue hover:underline">{t("skip")}</Link>
        <div className="hidden text-small sm:[@media(hover:hover)_and_(pointer:fine)]:block">
          <Checkbox
            checked={!keysOff}
            onChange={(e) => {
              setKeysOff(!e.target.checked);
              store("local", KEYS_KEY, !e.target.checked);
            }}
          >
            {t("keys")}
          </Checkbox>
        </div>
      </div>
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
