// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { loadStripe } from "@stripe/stripe-js/pure";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { recheck, type Settled } from "@/lib/donate-outcome";
import type { DonateLabels } from "./labels";
import { Panel } from "./panel";

/**
 * Nobody knows whether the payment went through (the connection dropped while the bank was
 * answering). Trying again could charge twice, so here one can only ask about that same payment.
 */
export function UnknownPayment({ publishableKey, secret, labels, level, onSettled }: { publishableKey: string; secret: string; labels: DonateLabels; level?: 1 | 2; onSettled: (s: Settled) => void }) {
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  const lock = useRef(false);

  const check = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const stripe = await loadStripe(publishableKey, { locale: "bg" }).catch(() => null);
      const s: Settled = stripe ? await recheck(stripe, secret) : { outcome: "unknown" };
      if (s.outcome === "unknown") setAsked(true);
      else onSettled(s);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return (
    <Panel
      testId="payment-unknown"
      icon="warn"
      level={level}
      title={labels.unknownTitle}
      actions={<Button variant="primary" size="lg" onClick={check} state={busy ? "pending" : "idle"} stateLabel={labels.checking}>{labels.check}</Button>}
    >
      <p>{labels.unknownText}</p>
      {asked && !busy ? <ErrorState inline title={labels.stillUnknown} /> : null}
    </Panel>
  );
}
