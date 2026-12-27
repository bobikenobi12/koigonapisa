// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { GOING, leaves } from "@/lib/ui/going";

/** A page that comes sooner than this needs no sign. */
const SOON = 300;
/** A navigation that ended where it began (a redirect back) says nothing more after this. */
const LOST = 30_000;

function Bar() {
  const t = useTranslations("ui.states");
  const path = usePathname();
  const query = useSearchParams().toString();
  const [from, setFrom] = useState<string | null>(null);
  const here = `${path}?${query}`;

  useEffect(() => {
    let soon: number | undefined;
    let lost: number | undefined;
    const stop = () => {
      window.clearTimeout(soon);
      window.clearTimeout(lost);
    };
    const go = (e: Event) => {
      stop();
      setFrom(null);
      if (!leaves((e as CustomEvent<string>).detail, window.location.href)) return;
      soon = window.setTimeout(() => setFrom(here), SOON);
      lost = window.setTimeout(() => setFrom(null), LOST);
    };
    window.addEventListener(GOING, go);
    // the page is there: `here` is another one and the effect runs again
    return () => {
      stop();
      window.removeEventListener(GOING, go);
    };
  }, [here]);

  const going = from === here;
  return (
    <>
      <span role="status" className="sr-only">{going ? t("going") : ""}</span>
      {going ? <span data-testid="pending" aria-hidden="true" className="k-going" /> : null}
    </>
  );
}

/**
 * The next page is on its way: a thin ink line under the top bar, once for the whole site, after 0.3 s.
 * Not a `loading.tsx`: above a route that calls notFound() or redirects it would answer 200.
 */
export function Going() {
  return <Suspense><Bar /></Suspense>;
}
