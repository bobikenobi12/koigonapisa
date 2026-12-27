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
 * Where the bank's page sends the donor back (3-D Secure). `said` is what Stripe told the server
 * about this payment, never what the address says. Where the server got no answer, the browser asks.
 */
export function DonateReturn({ said, secret, publishableKey, labels }: { said: Outcome; secret: string; publishableKey: string | null; labels: DonateLabels }) {
  const [outcome, setOutcome] = useState(said);

  useEffect(() => {
    // the secret does not stay in the address bar and the history
    window.history.replaceState(window.history.state, "", window.location.pathname);
    if (said !== "unknown" || !publishableKey) return;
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

  if (outcome === "unknown") {
    if (!publishableKey) {
      // the card form is off, and Stripe.js with it: the server is asked again
      const again = `/podkrepa/blagodarim?${new URLSearchParams({ payment_intent: secret.split("_secret_")[0]!, payment_intent_client_secret: secret })}`;
      return <Panel level={1} focus={false} testId="payment-unknown" icon="warn" title={labels.unknownTitle} actions={<ButtonLink variant="primary" size="lg" href={again} prefetch={false}>{labels.check}</ButtonLink>}><p>{labels.unknownText}</p></Panel>;
    }
    return <UnknownPayment level={1} publishableKey={publishableKey} secret={secret} labels={labels} onSettled={(s) => setOutcome(s.outcome)} />;
  }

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
