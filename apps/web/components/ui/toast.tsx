// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useState } from "react";
import { Icon } from "./icon";

interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}

const EVENT = "ui:toast";
let last = 0;

/**
 * A line at the corner that something was done, gone after five seconds: „Копирано“ with nothing
 * better to show it on. With `action` for an undo it stays ten. Never for an error or for anything
 * the reader must act on.
 */
export function toast(text: string, action?: Toast["action"]) {
  window.dispatchEvent(new CustomEvent<Toast>(EVENT, { detail: { id: ++last, text, action } }));
}

/** Stands once in the layout. */
export function Toaster() {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => {
    const drop = (id: number) => setList((l) => l.filter((x) => x.id !== id));
    const on = (e: Event) => {
      const t = (e as CustomEvent<Toast>).detail;
      setList((l) => [...l.slice(-2), t]);
      window.setTimeout(() => drop(t.id), t.action ? 10_000 : 5_000);
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return (
    <div className="k-toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className="k-toast">
          <Icon name="check" />
          <span>{t.text}</span>
          {t.action ? (
            <button
              type="button"
              onClick={() => {
                t.action?.run();
                setList((l) => l.filter((x) => x.id !== t.id));
              }}
            >
              {t.action.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
