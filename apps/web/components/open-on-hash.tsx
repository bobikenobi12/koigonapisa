// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect } from "react";
import { fragment } from "@/lib/ui/fragment";

/**
 * A link to a folded section (`/za-yuristi#danni`) opens it: the `<details>` with that id, or the
 * one around it, is opened and scrolled to, on load and on every change of the fragment.
 */
export function OpenOnHash() {
  useEffect(() => {
    const open = () => {
      const id = fragment();
      const el = id ? document.getElementById(id) : null;
      const details = el?.closest("details");
      if (!el || !details) return;
      details.open = true;
      el.scrollIntoView();
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  return null;
}
