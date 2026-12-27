// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { loadStripe } from "@stripe/stripe-js/pure";
import { useEffect, useState } from "react";
import { ButtonLink } from "@/components/ui/button";
import { TextLink } from "@/components/ui/link";
import { readDraft, saveDraft } from "@/lib/donate-draft";
import { outcomeOf, type Outcome } from "@/lib/donate-outcome";
import type { DonateLabels } from "./labels";
import { Panel } from "./panel";
import { UnknownPayment } from "./unknown-payment";

/**
 * Where the bank's page sends the donor back (3-D Secure). The address says how it went, but an
 * address can be old or typed: where Stripe gave the payment's own secret, Stripe is asked too, and
 * its answer wins. No answer changes nothing on the page.
 */
export function DonateReturn({ said, secret, publishableKey, labels }: { said: Outcome; secret: string | null; publishableKey: string | null; labels: DonateLabels }) {
  const [outcome, setOutcome] = useState(said);

  useEffect(() => {
    // the secret does not stay in the address bar and the history
    window.history.replaceState(window.history.state, "", `${window.location.pathname}?redirect_status=${said}`);
    if (!secret || !publishableKey) return;
    let gone = false;
    (async () => {
      const stripe = await loadStripe(publishableKey, { locale: "bg" }).catch(() => null);
      const now = outcomeOf((await stripe?.retrievePaymentIntent(secret).catch(() => null))?.paymentIntent?.status);
      if (!gone && now !== "unknown") setOutcome(now);
    })();
    return () => {
      gone = true;
    };
  }, [secret, said, publishableKey]);

  useEffect(() => {
    const d = readDraft();
    if (outcome === "succeeded" || outcome === "processing") saveDraft(null);
    // not paid: the form on /podkrepa may take the same try again, and must not ask about it
    else if (d && outcome !== "unknown") saveDraft({ ...d, secret: undefined });
  }, [outcome]);

  if (outcome === "unknown" && secret && publishableKey)
    return <UnknownPayment level={1} publishableKey={publishableKey} secret={secret} labels={labels} onSettled={(s) => setOutcome(s.outcome)} />;

  const after = (
    <>
      <TextLink look="action" href="/aktove">{labels.doneActs}</TextLink>
      <TextLink look="action" href="/za-proekta#zadachi">{labels.doneJoin}</TextLink>
    </>
  );
  if (outcome === "succeeded") return <Panel level={1} focus={false} testId="donate-done" icon="heart" title={labels.doneTitle} actions={after}><p>{labels.doneText}</p></Panel>;
  if (outcome === "processing") return <Panel level={1} focus={false} testId="donate-done" icon="clock" title={labels.processingTitle} actions={after}><p>{labels.processing}</p></Panel>;
  return (
    <Panel level={1} focus={false} testId="donate-failed" icon="warn" title={labels.failedTitle} actions={<ButtonLink variant="primary" size="lg" href="/podkrepa">{labels.failedRetry}</ButtonLink>}>
      <p>{labels.failedText}</p>
    </Panel>
  );
}
