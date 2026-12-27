// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { num } from "@/lib/ui/num";
import { formQuery } from "@/lib/ui/form-query";
import { VisuallyHidden } from "./a11y";
import { Button } from "./button";
import { Icon } from "./icon";

/**
 * The filters of a list: a GET form. Without JavaScript the button sends it. With it a choice acts
 * at once, words on Enter; the address changes, the page comes back to page 1 and the reader stays
 * where they are. `lead` (the search field) is always in view; on a phone the rest folds behind
 * „Филтри“.
 */
export function FilterBar({ action, label, lead, count = 0, children }: { /** The path of the list, also the form's action. */ action: string; label: string; lead?: ReactNode; /** How many filters are on, shown on the phone's button. */ count?: number; children?: ReactNode }) {
  const t = useTranslations("ui.filters");
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (form: HTMLFormElement) => {
    const s = formQuery(form);
    start(() => router.push(s ? `${action}?${s}` : action, { scroll: false }));
  };
  return (
    <form
      action={action}
      method="get"
      aria-label={label}
      aria-busy={pending || undefined}
      className="k-busy grid gap-2.5"
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        go(e.currentTarget);
      }}
      onChange={(e: FormEvent<HTMLFormElement>) => {
        const f = e.target as HTMLElement;
        // a multi-select applies when it closes; a text field on Enter
        if (f instanceof HTMLSelectElement || (f instanceof HTMLInputElement && f.type === "checkbox" && !f.closest(".k-ms"))) go(e.currentTarget);
      }}
    >
      {lead}
      {children ? (
        <>
          <details className="k-more k-more--filters sm:hidden [&:not([open])+div]:max-sm:hidden">
            <summary data-testid="filters-open">
              <Icon name="filter" />
              <span>{t("title")}{count ? ` (${num(count)})` : ""}</span>
            </summary>
          </details>
          <div className="flex flex-wrap items-center gap-2.5 max-sm:[&>*]:w-full">{children}</div>
        </>
      ) : null}
      <noscript><Button type="submit" variant="primary">{t("apply")}</Button></noscript>
    </form>
  );
}

export interface Option {
  value: string;
  label: string;
  /** How many the list would show with it. */
  count?: number;
}

/**
 * Several values of one filter, in a <details>: works without JavaScript inside a form. With it the
 * choice is applied when the panel closes (Esc, a click outside, „Покажете“); „само това“ leaves one.
 */
export function MultiSelect({ name, label, options, selected }: { name: string; label: string; options: Option[]; selected: string[] }) {
  const t = useTranslations("ui.filters");
  const [picked, setPicked] = useState<string[]>(selected);
  const [seen, setSeen] = useState(selected.join());
  const box = useRef<HTMLDetailsElement>(null);
  const applied = useRef(selected.join());
  // the address changed (a chip's ×, Back): the boxes follow it
  if (seen !== selected.join()) {
    setSeen(selected.join());
    setPicked(selected);
  }
  useEffect(() => {
    applied.current = selected.join();
  }, [selected]);

  const close = (focus = false) => {
    const d = box.current;
    if (!d?.open) return;
    d.open = false;
    if (focus) d.querySelector("summary")?.focus();
  };
  const apply = () => {
    const now = options.map((o) => o.value).filter((v) => picked.includes(v)).join();
    if (now === applied.current) return;
    applied.current = now;
    box.current?.closest("form")?.requestSubmit();
  };

  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (box.current?.open && !box.current.contains(e.target as Node)) box.current.open = false;
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, []);

  const names = options.filter((o) => picked.includes(o.value)).map((o) => o.label);
  return (
    <details
      ref={box}
      className="k-ms"
      onToggle={(e) => {
        if (!e.currentTarget.open) apply();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !box.current?.open) return;
        e.stopPropagation();
        close(true);
      }}
    >
      <summary className="k-input sm:!w-auto">
        <span className="min-w-0 truncate">{names.length === 1 ? names[0] : label}</span>
        {names.length > 1 ? <span className="k-badge k-badge--count">{names.length}</span> : null}
        {names.length ? <VisuallyHidden>{names.length === 1 ? ` (${label})` : `: ${names.join(", ")}`}</VisuallyHidden> : null}
        <Icon name="down" />
      </summary>
      <div className="k-ms__panel" role="group" aria-label={label}>
        <ul>
          {options.map((o) => (
            <li key={o.value} className="k-ms__row">
              <label className="k-choice">
                <input
                  type="checkbox"
                  name={name}
                  value={o.value}
                  checked={picked.includes(o.value)}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, o.value] : picked.filter((v) => v !== o.value))}
                />
                <span>{o.label}</span>
              </label>
              {o.count !== undefined ? <small>{num(o.count)}</small> : null}
              <button type="button" aria-label={t("onlyName", { name: o.label })} onClick={() => setPicked([o.value])}>{t("only")}</button>
            </li>
          ))}
        </ul>
        <div className="mt-1 flex items-center justify-between border-t border-rule pt-1.5">
          <Button size="sm" variant="quiet" disabled={!picked.length} onClick={() => setPicked([])}>{t("clear")}</Button>
          <Button size="sm" variant="primary" onClick={() => close(true)}>{t("show")}</Button>
        </div>
      </div>
    </details>
  );
}
