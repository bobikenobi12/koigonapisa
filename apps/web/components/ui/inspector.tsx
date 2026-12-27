// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import type { Tier } from "@murtvi/schema";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { UiState } from "@/lib/ui/state";
import { ButtonLink, IconButton } from "./button";
import { ErrorState, reasonOf } from "./error-state";
import { LawQuote } from "./law";
import { StateMark, TierMark } from "./marks";
import { SkeletonBlock } from "./states";

/** What the panel shows for one citation. Plain data, so it can come with the page or from an address. */
export interface InspectItem {
  /** „чл. 82а ЗАНН“ */
  title: string;
  /** The act's full title. */
  act?: string;
  state?: UiState;
  /** Instead of the state's usual word. */
  word?: string;
  tier?: Tier;
  /** The cited text on the day. */
  text?: string;
  /** Name and value: „Отменена“ „ДВ, бр. 109/2020“. */
  facts?: { label: string; value: string }[];
  href: string;
  /** The main button; „Отворете разпоредбата“ by itself. */
  action?: string;
  /** A second way on: the problem's page. */
  more?: { href: string; label: string };
}

type Shown = { at: "closed" } | { at: "loading"; id: string } | { at: "ready"; id: string; item: InspectItem } | ({ at: "error"; id: string } & ReturnType<typeof reasonOf>);

const WIDE = "(min-width: 64rem)";

/**
 * Shows what a citation leads to without leaving the text: a panel at the right on wide screens (the
 * text stays readable and clickable, the next citation replaces the first), a sheet from the bottom
 * on a phone. Wraps the text; its citations are plain links with `data-inspect="<key>"` (CiteLink
 * `inspect`), so without JavaScript, or with ⌘ held, they open the page.
 *
 * `items` are the ones sent with the page; for the rest `src` is the address that answers an
 * InspectItem as JSON, with {id} in it.
 */
export function Inspect({ items = {}, src, children }: { items?: Record<string, InspectItem>; src?: string; children: ReactNode }) {
  const t = useTranslations("ui.inspect");
  const c = useTranslations("ui.common");
  const [shown, setShown] = useState<Shown>({ at: "closed" });
  const panel = useRef<HTMLDialogElement>(null);
  const from = useRef<HTMLElement | null>(null);
  const asked = useRef<AbortController | null>(null);

  const load = useCallback(
    async (id: string) => {
      asked.current?.abort();
      const ready = items[id];
      if (ready) return setShown({ at: "ready", id, item: ready });
      setShown({ at: "loading", id });
      const ask = new AbortController();
      asked.current = ask;
      try {
        const r = await fetch(src!.replace("{id}", encodeURIComponent(id)), { signal: AbortSignal.any([ask.signal, AbortSignal.timeout(10_000)]) });
        if (!r.ok) throw r;
        const item = (await r.json()) as InspectItem;
        if (!ask.signal.aborted) setShown({ at: "ready", id, item });
      } catch (e) {
        if (!ask.signal.aborted) setShown({ at: "error", id, ...reasonOf(e) });
      }
    },
    [items, src],
  );

  const open = shown.at !== "closed";
  const id = shown.at === "closed" ? undefined : shown.id;

  useEffect(() => {
    const d = panel.current;
    if (!d || !open || d.open) return;
    if (matchMedia(WIDE).matches) d.show();
    else d.showModal();
  }, [open]);

  // on wide screens the panel is not modal: Esc is ours
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) panel.current?.close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // the citation that is open is marked in the text
  useEffect(() => {
    const el = from.current;
    if (!id || !el) return;
    el.setAttribute("aria-expanded", "true");
    return () => el.removeAttribute("aria-expanded");
  }, [id]);

  const onClick = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const a = (e.target as Element).closest<HTMLElement>("[data-inspect]");
    const key = a?.dataset.inspect;
    if (!a || !key || (!items[key] && !src)) return;
    e.preventDefault();
    from.current = a;
    void load(key);
  };

  const item = shown.at === "ready" ? shown.item : undefined;
  return (
    <div onClickCapture={onClick}>
      {children}
      {open ? (
        <dialog
          ref={panel}
          className="k-insp"
          aria-label={item?.title ?? t("title")}
          onClose={() => {
            asked.current?.abort();
            setShown({ at: "closed" });
            from.current?.focus();
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) e.currentTarget.close();
          }}
        >
          <div className="flex items-start justify-between gap-3 py-2.5 pr-2 pl-5">
            <div className="pt-2" aria-live="polite">
              {item ? (
                <>
                  <h2 className="text-title">{item.title}</h2>
                  {item.act ? <p className="mt-0.5 text-small text-ink-2">{item.act}</p> : null}
                </>
              ) : (
                <h2 className="text-title">{t("title")}</h2>
              )}
            </div>
            <IconButton icon="close" label={c("close")} noTip onClick={() => panel.current?.close()} />
          </div>
          <div className="grid min-h-0 flex-1 content-start gap-3.5 overflow-y-auto overscroll-contain px-5 pt-1 pb-5">
            {shown.at === "loading" ? <SkeletonBlock count={5} /> : null}
            {shown.at === "error" ? <ErrorState reason={shown.reason} retryAfter={shown.retryAfter} onRetry={() => void load(shown.id)} /> : null}
            {item ? (
              <>
                {item.state || item.tier ? (
                  <div className="k-meta">
                    {item.state ? <StateMark state={item.state}>{item.word}</StateMark> : null}
                    {item.tier ? <TierMark tier={item.tier} /> : null}
                  </div>
                ) : null}
                {item.text ? <LawQuote small label={item.title}>{item.text}</LawQuote> : null}
                {item.facts?.length ? (
                  <dl className="grid gap-2 border-t border-rule pt-3 text-small">
                    {item.facts.map((f) => (
                      <div key={f.label}>
                        <dt className="text-ink-3">{f.label}</dt>
                        <dd className="text-ui">{f.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 pt-1">
                  <ButtonLink href={item.href} variant="primary">{item.action ?? t("open")}</ButtonLink>
                  {item.more ? <ButtonLink href={item.more.href} variant="quiet">{item.more.label}</ButtonLink> : null}
                </div>
              </>
            ) : null}
          </div>
        </dialog>
      ) : null}
    </div>
  );
}
