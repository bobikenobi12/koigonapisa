// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { checkDay, writeDay } from "@/lib/ui/day-text";
import { IconButton } from "./button";
import { cx } from "./cx";
import { FieldError } from "./field";

const never = () => () => {};
const canPick = () => typeof HTMLInputElement.prototype.showPicker === "function";

/**
 * A day, written as дд.мм.гггг whatever the language of the browser (its own date field follows the
 * browser, not the page). Also reads „12.5.2020“, „12052020“, „12 май 2020“ and „2020-05-12“. `day`,
 * `defaultDay`, `min`, `max` and what `onDay` and the form get are always „ГГГГ-ММ-ДД“; without
 * JavaScript the form sends what is written and proxy.ts reads it the same way (lib/ui/day-text.ts).
 *
 * A day that is not one, or is outside `min` and `max`, says so under the field when the reader
 * leaves it, and the form is not sent. The calendar button is there where the browser can open its own.
 */
export function DateField({
  label,
  hint,
  error,
  optional,
  name,
  day,
  defaultDay = "",
  min,
  max,
  onDay,
  inline,
  hideLabel,
  required,
  inputRef,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  /** What the server or the page found wrong; shown before the field's own words. */
  error?: ReactNode;
  optional?: ReactNode;
  name: string;
  /** Controlled: the page's day. What is being typed stays in the field until it is a day. */
  day?: string;
  defaultDay?: string;
  min?: string;
  max?: string;
  /** A whole new day, „“ when the field is emptied, undefined while it holds no day. */
  onDay?: (day: string | undefined) => void;
  /** The label beside the field, in a bar of filters or tools. */
  inline?: boolean;
  /** The label only for a screen reader. */
  hideLabel?: boolean;
  required?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  className?: string;
}) {
  const t = useTranslations("ui.date");
  const id = useId();
  const given = day ?? defaultDay;
  const [text, setText] = useState(() => writeDay(given));
  const [seen, setSeen] = useState(given);
  const [left, setLeft] = useState(false);
  const own = useRef<HTMLInputElement>(null);
  const field = inputRef ?? own;
  const picker = useRef<HTMLInputElement>(null);
  const picks = useSyncExternalStore(never, canPick, () => false);

  const now = checkDay(text, min, max);
  // the page changed the day (a link, Back, a step): the field follows, unless it already says it
  if (seen !== given) {
    setSeen(given);
    if (now.day !== given) {
      setText(writeDay(given));
      setLeft(false);
    }
  }

  const problem = now.problem ?? (required && !now.day ? "required" : undefined);
  const wrong = problem ? t(problem, { min: min ? writeDay(min) : "", max: max ? writeDay(max) : "" }) : "";
  const said = error ?? (left && wrong ? wrong : undefined);

  useEffect(() => {
    field.current?.setCustomValidity(wrong);
  }, [wrong, field]);

  // the form carries the day, not the way it was written
  useEffect(() => {
    const form = field.current?.form;
    if (!form) return;
    const put = (e: FormDataEvent) => {
      const { day: d } = checkDay(field.current?.value ?? "");
      if (d && e.formData.has(name)) e.formData.set(name, d);
    };
    form.addEventListener("formdata", put);
    return () => form.removeEventListener("formdata", put);
  }, [name, field]);

  const write = (next: string) => {
    setText(next);
    const { day: d } = checkDay(next, min, max);
    if (d !== undefined || now.day !== undefined) onDay?.(d);
    if (d !== undefined) setLeft(false);
  };

  return (
    <div className={cx("k-date", inline && "k-date--inline", className)}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : inline ? undefined : "k-label"}>
        {label}
        {optional ? <span className="font-normal text-ink-3"> – {optional}</span> : null}
      </label>
      <div className="k-date__box">
        <input
          ref={field}
          id={id}
          name={name}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          placeholder={t("placeholder")}
          value={text}
          required={required}
          aria-describedby={`${id}-${said ? "e" : "h"}`}
          aria-invalid={said ? true : undefined}
          onChange={(e) => {
            const v = e.target.value;
            // the number keys of a phone have no dot: it comes by itself
            const typed = v.length === text.length + 1 && v.startsWith(text) && window.matchMedia("(pointer: coarse)").matches;
            write(typed && /^\d\d(\.\d\d)?$/.test(v) ? `${v}.` : v.replace(/\.{2,}/g, "."));
          }}
          onBlur={() => {
            if (now.day) setText(writeDay(now.day));
            setLeft(Boolean(text.trim()));
          }}
          onInvalid={(e) => {
            // our words under the field, not the browser's bubble in its own language
            e.preventDefault();
            setLeft(true);
            const first = e.currentTarget.form?.querySelector(":invalid:not(fieldset)");
            if (!first || first === e.currentTarget) e.currentTarget.focus();
          }}
          className="k-input"
        />
        {picks ? (
          <>
            <IconButton
              icon="calendar"
              label={t("open")}
              noTip
              onClick={() => {
                const p = picker.current;
                if (!p) return;
                p.value = now.day ?? "";
                try {
                  p.showPicker();
                } catch {
                  field.current?.focus();
                }
              }}
            />
            <input ref={picker} type="date" tabIndex={-1} aria-hidden="true" min={min} max={max} className="k-date__native" onChange={(e) => e.target.value && write(writeDay(e.target.value))} />
          </>
        ) : null}
      </div>
      {said ? <FieldError id={`${id}-e`}>{said}</FieldError> : <p id={`${id}-h`} className={inline || hideLabel ? "sr-only" : "k-hint"}>{hint ?? t("hint")}</p>}
    </div>
  );
}
