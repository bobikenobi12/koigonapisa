// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect } from "react";

/**
 * „/akt/zdvp#chl-189“ when чл. 189 stands on another page of the text (or a change on another page
 * of an issue): the contents know which one, so go there. Without JavaScript the reader lands at
 * the top, with the contents in front of them.
 */
export function HashPage() {
  useEffect(() => {
    const go = () => {
      const id = decodeURIComponent(location.hash.slice(1));
      if (!id || document.getElementById(id)) return;
      // the contents list articles; a paragraph is where its article is
      for (let at = id; at; at = at.includes("/") ? at.slice(0, at.lastIndexOf("/")) : "") {
        const link = [...document.querySelectorAll<HTMLAnchorElement>("[data-contents] a")].find((a) => decodeURIComponent(a.hash.slice(1)) === at);
        if (!link) continue;
        const to = new URL(link.href);
        if (to.pathname + to.search === location.pathname + location.search) return;
        to.hash = id;
        location.replace(to);
        return;
      }
    };
    go();
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, []);
  return null;
}
