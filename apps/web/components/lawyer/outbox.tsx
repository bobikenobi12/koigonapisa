// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { call } from "@/lib/api-client";
import { browserStores, newAttempt, saveDraft } from "@/lib/lawyer-draft";
import { CARD_SIGN_IN } from "@/lib/lawyer-form-ids";
import { bodyOf, due, given, loadOutbox, nextAt, reduceOutbox, saveOutbox, type OutItem, type Outbox } from "@/lib/lawyer-outbox";
import type { LawyerState } from "@/lib/lawyer-outcome";
import { joined } from "@/lib/ui/cite-words";
import { useStanding } from "./standing";

interface OutboxApi {
  box: Outbox;
  /** Problems answered here that a page drawn earlier does not know of. */
  given: string[];
  /** Takes the answer; it goes out by itself a few seconds later. */
  answer: (item: Pick<OutItem, "finding" | "label" | "href" | "values" | "seen">) => void;
}

const Ctx = createContext<OutboxApi>({ box: [], given: [], answer: () => {} });
export const useOutbox = () => useContext(Ctx);

const post = (i: OutItem) => ({ method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(bodyOf(i)) });

/**
 * Sends a signed-in lawyer's answers (lib/lawyer-outbox.ts) while they go on to the next problem. It
 * sits in the lawyers' layout, so it lives from one problem to the next. `lawyer`: who is signed in.
 */
export function OutboxProvider({ lawyer, card, children }: { lawyer?: string; card: boolean; children: ReactNode }) {
  const router = useRouter();
  const [box, dispatch] = useReducer(reduceOutbox, []);
  const [loaded, setLoaded] = useState(false);
  const [beat, setBeat] = useState(0);
  const latest = useRef<Outbox>([]);
  const busy = useRef(false);

  useEffect(() => {
    queueMicrotask(() => {
      dispatch({ type: "loaded", items: loadOutbox(browserStores().local), now: Date.now() });
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    latest.current = box;
    if (loaded) saveOutbox(box, browserStores().local);
  }, [box, loaded]);

  // someone signed in: what waited for them goes now
  useEffect(() => {
    if (lawyer && loaded) dispatch({ type: "retry", now: Date.now() });
  }, [lawyer, loaded]);

  const send = useCallback(
    async (i: OutItem) => {
      if (busy.current) return;
      busy.current = true;
      dispatch({ type: "sending", finding: i.finding, now: Date.now() });
      const reply = await call<LawyerState>("/api/lawyer/answer", post(i), { timeoutMs: 25_000 });
      busy.current = false;
      dispatch({ type: "replied", finding: i.finding, attempt: i.attempt, reply, now: Date.now() });
      if (reply.ok && reply.data.status === "session-expired") router.refresh();
    },
    [router],
  );

  useEffect(() => {
    if (!loaded) return;
    const now = Date.now();
    const next = due(box, lawyer, now);
    if (next) {
      void send(next);
      return;
    }
    const at = nextAt(box, lawyer);
    if (at === undefined) return;
    const timer = setTimeout(
      () => {
        dispatch({ type: "tick", now: Date.now() });
        setBeat((b) => b + 1);
      },
      Math.max(50, at - now),
    );
    return () => clearTimeout(timer);
  }, [box, lawyer, loaded, send, beat]);

  useEffect(() => {
    const online = () => dispatch({ type: "retry", now: Date.now() });
    // the page goes away: what is held goes out now, and is asked about again when a page opens
    const leaving = () => {
      const held = latest.current.filter((i) => i.state === "held" && i.by === lawyer);
      if (!held.length) return;
      for (const i of held) void fetch("/api/lawyer/answer", post(i)).catch(() => undefined);
      const ids = new Set(held.map((i) => i.finding));
      saveOutbox(latest.current.map((i) => (ids.has(i.finding) ? { ...i, state: "sending", at: Date.now() } : i)), browserStores().local);
    };
    window.addEventListener("online", online);
    window.addEventListener("pagehide", leaving);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("pagehide", leaving);
    };
  }, [lawyer]);

  const undo = useCallback(
    (i: OutItem) => {
      dispatch({ type: "undone", finding: i.finding });
      // back as it was typed
      saveDraft(i.finding, { values: { ...i.values, verdict: undefined } }, browserStores());
      router.push(i.href);
    },
    [router],
  );

  const held = box.findLast((i) => i.state === "held" && i.by === lawyer);
  useEffect(() => {
    if (!held) return;
    const key = (e: KeyboardEvent) => {
      if (e.code !== "KeyZ" || !(e.ctrlKey || e.metaKey) || e.shiftKey || (e.target as HTMLElement).closest?.("input, textarea")) return;
      e.preventDefault();
      undo(held);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [held, undo]);

  const api = useMemo<OutboxApi>(
    () => ({
      box,
      given: lawyer ? given(box, lawyer) : [],
      answer: (item) => {
        if (lawyer) dispatch({ type: "answered", item: { ...item, attempt: newAttempt(), by: lawyer }, now: Date.now() });
      },
    }),
    [box, lawyer],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      <OutboxBar box={box} lawyer={lawyer} card={card} undo={undo} retry={() => dispatch({ type: "retry", now: Date.now() })} drop={(finding) => dispatch({ type: "dropped", finding })} />
    </Ctx.Provider>
  );
}

/** What became of the last answer, with „Отменете“ while it can be taken back; and the ones that did not go out. */
function OutboxBar({ box, lawyer, card, undo, retry, drop }: { box: Outbox; lawyer?: string; card: boolean; undo: (i: OutItem) => void; retry: () => void; drop: (finding: string) => void }) {
  const t = useTranslations("lawyers");
  const standing = useStanding();
  const mine = lawyer ? box.filter((i) => i.by === lawyer) : box;
  const last = mine.findLast((i) => i.state !== "failed");
  const failed = mine.filter((i) => i.state === "failed");
  const bad = failed[0];
  return (
    <div data-testid="outbox" className="wrap pointer-events-none sticky bottom-[calc(0.75rem+var(--dock-h))] z-float grid grid-cols-1 gap-2 pb-2 print:hidden">
      <div role="status">
        {last ? (
          <p className="pointer-events-auto flex w-fit max-w-full items-start gap-x-3 rounded-md bg-ink px-4 py-2 max-sm:text-small text-on-ink shadow-float">
            <Icon name={last.state === "sent" ? "check" : "clock"} className="mt-1" />
            {/* on a narrow phone „Отменете“ goes under the words, not beside a column of them */}
            <span className="flex min-w-0 flex-wrap items-center gap-x-4">
              <span className="min-w-0">
                {last.state === "sent"
                  ? `${t("outbox.sent", { label: joined(last.label) })} ${standing(last.standing)}`.trim()
                  : t("outbox.answered", { answer: t(`verdict.${last.values.verdict}`), label: joined(last.label) })}
              </span>
              {last.state === "held" ? (
                <button type="button" onClick={() => undo(last)} className="-mb-2 min-h-11 shrink-0 cursor-pointer font-semibold underline underline-offset-[0.18em] sm:-mt-2">{t("outbox.undo")}</button>
              ) : null}
            </span>
          </p>
        ) : null}
      </div>
      {bad?.trouble ? (
        <div role="alert" className="pointer-events-auto w-fit max-w-full rounded-md border border-red bg-sheet px-4 py-3 shadow-float">
          <p className="flex items-start gap-2.5">
            <Icon name={bad.trouble.key === "offline" ? "offline" : "warn"} className="mt-0.5 !size-5 text-red" />
            <span className="min-w-0">
              {t("outbox.waiting", { count: failed.length, label: joined(bad.label) })}{" "}
              {bad.trouble.key === "rate" ? t("notice.rate", { minutes: bad.trouble.minutes }) : t(`outbox.trouble.${bad.trouble.key}`)}
            </span>
          </p>
          <div className="mt-2 flex flex-wrap gap-2 empty:hidden">
            {bad.trouble.kind === "drop" ? <Button size="sm" onClick={() => drop(bad.finding)}>{t("outbox.drop")}</Button> : null}
            {bad.trouble.kind === "wait" || bad.trouble.kind === "ask" ? <Button size="sm" icon="refresh" onClick={retry}>{t("tryAgain")}</Button> : null}
            {bad.trouble.kind === "lawyer" ? <ButtonLink size="sm" href="#profil">{t("loginPasskey")}</ButtonLink> : null}
            {bad.trouble.kind === "lawyer" && card ? <Button size="sm" type="submit" form={CARD_SIGN_IN}>{t("signIn")}</Button> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
