// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useRef, useState, type ComponentProps, type Ref } from "react";
import { cx } from "./cx";
import { FieldError } from "./field";

/**
 * A long text. With `maxLength` it counts what is left once a fifth remains. The browser's own limit
 * is not used: it cuts a pasted text without a word. Past the limit everything stays in the field, the
 * error says by how much, and the form is not sent, also one with `noValidate`; the server checks again.
 */
export function Textarea({ maxLength, className, defaultValue, onChange, ref, "aria-describedby": described, "aria-invalid": invalid, ...rest }: Omit<ComponentProps<"textarea">, "value" | "ref"> & { defaultValue?: string; ref?: Ref<HTMLTextAreaElement> }) {
  const t = useTranslations("ui.field");
  const id = useId();
  const own = useRef<HTMLTextAreaElement | null>(null);
  const [n, setN] = useState(defaultValue?.length ?? 0);
  const left = maxLength === undefined ? 0 : maxLength - n;
  const over = left < 0;
  const near = maxLength !== undefined && left <= maxLength / 5;
  const says = over ? t("over", { count: -left }) : "";

  const both = useCallback(
    (el: HTMLTextAreaElement | null) => {
      own.current = el;
      if (typeof ref === "function") ref(el);
      else if (ref) ref.current = el;
    },
    [ref],
  );

  useEffect(() => {
    own.current?.setCustomValidity(says);
  }, [says]);
  useEffect(() => {
    const form = own.current?.form;
    if (!over || !form) return;
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      own.current?.focus();
    };
    form.addEventListener("submit", stop, true);
    return () => form.removeEventListener("submit", stop, true);
  }, [over]);

  return (
    <>
      <textarea
        ref={both}
        className={cx("k-input", className)}
        defaultValue={defaultValue}
        aria-describedby={[described, maxLength === undefined ? undefined : id].filter(Boolean).join(" ") || undefined}
        aria-invalid={over || invalid}
        onChange={(e) => {
          setN(e.target.value.length);
          onChange?.(e);
        }}
        onInvalid={(e) => {
          if (!over) return;
          e.preventDefault();
          e.currentTarget.focus();
        }}
        {...rest}
      />
      {maxLength === undefined ? null : over ? (
        <div role="alert"><FieldError id={id}>{t("over", { count: -left })}</FieldError></div>
      ) : (
        <p id={id} className="k-count" aria-live={near ? "polite" : "off"}>
          {near ? t("left", { count: left }) : t("max", { count: maxLength })}
        </p>
      )}
    </>
  );
}
