// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { call } from "@/lib/api-client";
import { browserStores, newAttempt, saveDraft } from "@/lib/lawyer-draft";
import { CARD_SIGN_IN } from "@/lib/lawyer-form-ids";
import { bodyOf, due, given, loadOutbox, nextAt, reduceOutbox, saveOutbox, type OutItem, type Outbox } from "@/lib/lawyer-outbox";
import type { LawyerState } from "@/lib/lawyer-outcome";
import { SECONDARY } from "./form-parts";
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
    <div data-testid="outbox" className="sticky bottom-4 z-10 mx-auto max-w-3xl space-y-2 px-4 text-[14px]">
      <div role="status">
        {last ? (
          <p className="mc-panel flex flex-wrap items-center gap-x-4 gap-y-2 bg-surface p-3">
            <span>
              {last.state === "sent"
                ? `${t("outbox.sent", { label: last.label })} ${standing(last.standing)}`.trim()
                : t("outbox.answered", { answer: t(`verdict.${last.values.verdict}`), label: last.label })}
            </span>
            {last.state === "held" ? <button type="button" onClick={() => undo(last)} className="mc-link">{t("outbox.undo")}</button> : null}
          </p>
        ) : null}
      </div>
      {bad?.trouble ? (
        <div role="alert" className="mc-panel bg-surface p-3">
          <p>
            {t("outbox.waiting", { count: failed.length, label: bad.label })}{" "}
            {bad.trouble.key === "rate" ? t("notice.rate", { minutes: bad.trouble.minutes }) : t(`outbox.trouble.${bad.trouble.key}`)}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {bad.trouble.kind === "drop" ? <button type="button" onClick={() => drop(bad.finding)} className={SECONDARY}>{t("outbox.drop")}</button> : null}
            {bad.trouble.kind === "wait" || bad.trouble.kind === "ask" ? <button type="button" onClick={retry} className={SECONDARY}>{t("tryAgain")}</button> : null}
            {bad.trouble.kind === "lawyer" ? <a href="#profil" className={SECONDARY}>{t("loginPasskey")}</a> : null}
            {bad.trouble.kind === "lawyer" && card ? <button type="submit" form={CARD_SIGN_IN} className={SECONDARY}>{t("signIn")}</button> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
