// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { type ReactNode, useState } from "react";
import { PageHead } from "@/components/ui/layout";
import { allGiven } from "@/lib/lawyer-outbox";
import { useOutbox } from "./outbox";

/** Whether nothing is left for this lawyer; `left` may still name answers given a moment ago, which only this browser knows of. */
function useAllGiven(left: string[]): boolean {
  const { given } = useOutbox();
  // once done it stays so: a sent answer leaves the browser's list after a minute, the page does not know
  const [was, setWas] = useState(false);
  const now = allGiven(left, given);
  if (now && !was) setWas(true);
  return now || was;
}

/** The way to the next problem, while there is one for this lawyer. */
export function WhileLeft({ left, done, children }: { left: string[]; done: ReactNode; children: ReactNode }) {
  return useAllGiven(left) ? done : children;
}

/**
 * The head of /za-yuristi after the last problem of a choice. „Готово“ only when nothing is left for this
 * lawyer.
 */
export function QueueHead({ left, done, open }: { left: string[]; done: { title: string; deck: string }; open: { title: string; deck: string } }) {
  const head = useAllGiven(left) ? done : open;
  return <PageHead title={head.title} deck={head.deck} />;
}
