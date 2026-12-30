// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { billingOp, billingWords, type BillingWords } from "@/lib/billing-client";

/** The subscription on /dostup (docs/BILLING.md): one button to Stripe's page. Back from there, `onChange` is told once the server has looked. */
export function Subscription({ onChange }: { onChange: () => Promise<void> }) {
  const ta = useTranslations("account");
  const [words, setWords] = useState<BillingWords | "failed">();
  const [state, setState] = useState<"idle" | "pending" | "failed">("idle");
  const looked = useRef(false);

  const read = useCallback(async () => {
    const url = new URL(window.location.href);
    if (!looked.current && url.searchParams.has("obnovi")) {
      looked.current = true;
      if ((await billingOp("check")).ok) {
        url.searchParams.delete("obnovi");
        window.history.replaceState(window.history.state, "", url);
        await onChange();
      }
    }
    setWords((await billingWords()) ?? "failed");
  }, [onChange]);
  useEffect(() => {
    // the browser may bring this page back as it was left, still waiting
    const shown = (e: PageTransitionEvent) => {
      if (e.persisted) setState("idle");
    };
    window.addEventListener("pageshow", shown);
    // not in the effect itself: the first answer comes later anyway
    const first = setTimeout(() => void read(), 0);
    return () => {
      clearTimeout(first);
      window.removeEventListener("pageshow", shown);
    };
  }, [read]);

  if (!words) return null;
  if (words === "failed") return <ErrorState inline title={ta("note.failed")} onRetry={() => void read()} />;
  const go = async () => {
    setState("pending");
    const { url } = await billingOp(words.op);
    if (url) window.location.assign(url);
    else {
      setState("failed");
      // perhaps there is no longer anything to manage
      void onChange();
    }
  };
  return (
    <div className="grid grid-cols-1 gap-3" data-testid="billing">
      {words.ends ? <p>{words.ends}</p> : null}
      {state === "failed" ? <ErrorState inline title={ta("note.failed")} /> : null}
      <div><Button state={state === "pending" ? "pending" : "idle"} stateLabel={ta("waiting")} onClick={() => void go()}>{words.label}</Button></div>
    </div>
  );
}
