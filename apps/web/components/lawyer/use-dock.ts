// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useCallback, useRef } from "react";

/**
 * A bar fixed to the bottom of a phone's screen: while it is there, `--dock-h` (app/globals.css)
 * is its height, so the page, the toasts and the undo bar keep clear of it.
 */
export function useDock(on: boolean) {
  const watch = useRef<ResizeObserver>(undefined);
  return useCallback(
    (el: HTMLElement | null) => {
      const root = document.documentElement;
      watch.current?.disconnect();
      watch.current = undefined;
      if (!el || !on) {
        root.style.removeProperty("--dock-h");
        return;
      }
      const measure = () => root.style.setProperty("--dock-h", getComputedStyle(el).position === "fixed" ? `${el.offsetHeight}px` : "0px");
      measure();
      watch.current = new ResizeObserver(measure);
      watch.current.observe(el);
    },
    [on],
  );
}
