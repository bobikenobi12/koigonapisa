// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useCallback, useEffect, useRef } from "react";
import { fold } from "@/lib/search-text";
import type { SearchOption } from "./search/search-options";
import { SearchPanel, hasNews } from "./search/search-panel";
import { useSearchBox } from "./search/use-search-box";
import { IconButton } from "./ui/button";
import { SearchInput } from "./ui/field";
import { Icon } from "./ui/icon";

export interface PaletteLabels {
  open: string;
  placeholder: string;
  pages: string;
  hint: string;
  close: string;
}

export interface PaletteProps {
  places: { href: string; label: string }[];
  labels: PaletteLabels;
  onClose: () => void;
}

/**
 * The search dialog (⌘K, Ctrl+K, „/“): the results of the page's own field (components/search) and
 * the places of the site. A problem is found by its id, a provision by its address. A modal
 * <dialog>: the focus stays inside, Esc closes it, the focus goes back to the button. It stays open
 * until the chosen page is here, so that a slow one is seen to be on its way.
 */
export function CommandPalette({ places, labels, onClose }: PaletteProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pages = useCallback(
    (q: string): SearchOption[] => {
      const n = fold(q);
      return places.filter((p) => !q || fold(p.label).split(/\s+/).some((w) => w.startsWith(n)) || fold(p.label).startsWith(n)).map((p) => ({ id: `g:${p.href}`, group: "pages", icon: "right", title: p.label, href: p.href, ...(q && fold(p.label) === n ? { exact: true } : {}) }));
    },
    [places],
  );
  const box = useSearchBox({ places: pages });
  const { going, readRecent } = box;

  useEffect(() => {
    dialog.current?.showModal();
    input.current?.focus();
    readRecent();
    // once, when it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const went = useRef(false);
  useEffect(() => {
    if (going) went.current = true;
    else if (went.current) dialog.current?.close();
  }, [going]);

  const showing = hasNews(box) || box.items.length > 0;
  return (
    <dialog
      ref={dialog}
      aria-label={labels.open}
      aria-busy={going || undefined}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      className="mx-auto mt-2 mb-0 max-h-[calc(100dvh-1rem)] w-[min(48.75rem,calc(100vw-1rem))] max-w-none flex-col overflow-hidden rounded-md border-2 border-ink bg-sheet p-0 text-ink shadow-float backdrop:bg-(--veil) open:flex sm:mt-[4.5rem] sm:max-h-[calc(100dvh-6rem)]"
    >
      <form
        action="/tarsene"
        role="search"
        className="shrink-0"
        onSubmit={(e) => {
          e.preventDefault();
          box.submit();
        }}
      >
        <SearchInput
          big
          ref={input}
          name="q"
          label={labels.open}
          placeholder={labels.placeholder}
          value={box.q}
          enterKeyHint="search"
          role="combobox"
          aria-expanded={box.items.length > 0}
          aria-controls="cp"
          aria-autocomplete="list"
          aria-activedescendant={box.active >= 0 ? `cp-${box.active}` : undefined}
          className="rounded-none border-0 !outline-0 max-sm:!pr-1 max-sm:!pl-3.5"
          onChange={(e) => box.setQ(e.target.value)}
          onKeyDown={box.onKeyDown}
          onPaste={box.onPaste}
        >
          {going ? (
            <span data-testid="pending" role="status">
              <Icon name="refresh" className="animate-spin" />
              <span className="sr-only">{box.t("searching")}</span>
            </span>
          ) : null}
          <IconButton icon="close" label={labels.close} noTip onClick={() => dialog.current?.close()} />
        </SearchInput>
      </form>
      {showing ? (
        <div className="min-h-0 overflow-y-auto overscroll-contain border-t-2 border-ink">
          <SearchPanel id="cp" label={labels.open} box={box} pagesLabel={labels.pages} refocus={() => input.current?.focus()} />
        </div>
      ) : null}
      <p aria-hidden="true" className="shrink-0 border-t border-rule px-5 py-2 text-small text-ink-2 max-sm:hidden">{labels.hint}</p>
    </dialog>
  );
}
