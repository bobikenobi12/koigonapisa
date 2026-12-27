// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useTransition, type MouseEvent, type ReactNode } from "react";
import { Busy } from "@/components/ui/states";
import { RESULTS } from "./address";

interface Going {
  pending: boolean;
  go: (href: string) => void;
}
const Frame = createContext<Going | null>(null);

/** A click that asks for a new tab or a download is the browser's. */
export const plainClick = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** Going to an address, with a sign that it is on its way: the results page's own (SearchFrame), or the box's. */
export function useGoing(): Going {
  const frame = useContext(Frame);
  const router = useRouter();
  const [pending, start] = useTransition();
  return frame ?? { pending, go: (href) => start(() => router.push(href)) };
}

/**
 * The results page: another search, page or filter leaves the present rows in place, dimmed under a
 * moving line, until the new ones are here. The links stay links.
 */
export function SearchFrame({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (href: string) => start(() => router.push(href));
  return (
    <Frame value={{ pending, go }}>
      <div
        onClickCapture={(e) => {
          const a = (e.target as Element).closest("a[href]");
          const href = a?.getAttribute("href");
          if (!href || !(href === RESULTS || href.startsWith(`${RESULTS}?`)) || !plainClick(e) || a!.getAttribute("role") === "option") return;
          e.preventDefault();
          if (!pending) go(href);
        }}
      >
        {children}
      </div>
    </Frame>
  );
}

/** The part of the page that is redone. */
export function Redone({ children }: { children: ReactNode }) {
  const { pending } = useGoing();
  return <Busy on={pending}>{children}</Busy>;
}
