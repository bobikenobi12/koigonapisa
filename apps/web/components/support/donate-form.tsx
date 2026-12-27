// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import type { Appearance, Stripe, StripeElements } from "@stripe/stripe-js";
import { loadStripe } from "@stripe/stripe-js/pure";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState, type ErrorReason } from "@/components/ui/error-state";
import { ChoiceGroup, Field, FieldError, Input, Radio } from "@/components/ui/field";
import { TextLink } from "@/components/ui/link";
import { SkeletonBlock } from "@/components/ui/states";
import { call } from "@/lib/api-client";
import { newAttempt, readDraft, saveDraft, type Draft } from "@/lib/donate-draft";
import { mountPaymentElement } from "@/lib/donate-elements";
import { settle, type Settled } from "@/lib/donate-outcome";
import { SUGGESTED_EUR, formatEur, parseCents, validEmail, type Plan } from "@/lib/donation";
import { fill, type DonateLabels } from "./labels";
import { Panel } from "./panel";
import { UnknownPayment } from "./unknown-payment";

/** Stripe.js says nothing when its frame is blocked; after this long we say that it did not come. */
const LOAD_MS = 10_000;
/** The server makes up to four calls to Stripe for a monthly donation, each with its own retries. */
const INTENT_MS = 45_000;

/** The site's tokens (app/globals.css) as Stripe wants them: its frame does not see our CSS. */
function appearance(): Appearance {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    theme: "flat",
    disableAnimations: true,
    variables: {
      fontFamily: '"Sofia Sans", system-ui, sans-serif',
      fontSizeBase: "17px",
      fontSizeSm: "15px",
      colorPrimary: v("--ink"),
      colorBackground: v("--sheet"),
      colorText: v("--ink"),
      colorTextSecondary: v("--ink-2"),
      colorTextPlaceholder: v("--ink-3"),
      colorDanger: v("--red"),
      borderRadius: "3px",
      spacingUnit: "4px",
    },
    rules: {
      ".Input": { border: `1px solid ${v("--line")}`, boxShadow: "none", padding: "11px 12px" },
      ".Input:hover": { border: `1px solid ${v("--ink")}` },
      ".Input:focus": { border: `1px solid ${v("--focus") || v("--blue")}`, boxShadow: `0 0 0 3px ${v("--blue-soft")}` },
      ".Input--invalid": { border: `1px solid ${v("--red")}`, boxShadow: `inset 0 0 0 1px ${v("--red")}` },
      ".Tab": { border: `1px solid ${v("--line")}`, boxShadow: "none" },
      ".Tab--selected": { border: `1px solid ${v("--ink")}`, boxShadow: `inset 0 0 0 1px ${v("--ink")}` },
      ".Label": { fontWeight: "600", color: v("--ink") },
      ".Error": { fontWeight: "600" },
    },
  };
}

interface Receipt {
  plan: Plan;
  cents: number;
  email: string;
}

type Phase =
  | { at: "form"; round: number; draft: Draft | null; refused?: string }
  | { at: "unknown"; secret: string; receipt: Receipt | null }
  | { at: "done"; processing: boolean; receipt: Receipt | null };

const never = () => () => {};

interface Props {
  publishableKey: string;
  labels: DonateLabels;
  /** GitHub Sponsors, when it is another way to give. */
  github?: string;
  /** The stop page, when stopping works. */
  stop?: string;
}

const receiptOf = (d: Draft | null): Receipt | null => {
  const cents = d ? (d.other ? parseCents(d.other) : d.picked !== null ? d.picked * 100 : null) : null;
  return d && cents !== null ? { plan: d.plan, cents, email: d.email } : null;
};

/**
 * The card donation on /podkrepa: how often, how much, the e-mail for the receipt and Stripe's
 * Payment Element (card, Apple Pay, Google Pay). Elements start without a payment (Stripe's deferred
 * intent), so amount and plan can change freely; the server creates the PaymentIntent or
 * Subscription only on submit (app/api/donate/intent). Card data stays in Stripe's frames.
 *
 * Each round of the form is its own instance (keyed by `round`): „Дарете отново“ starts a new one,
 * so the Payment Element, the try's id and any intent are all new.
 */
export function DonateForm(props: Props) {
  // what this tab remembers is known only in the browser: the server's form is an empty one
  const client = useSyncExternalStore(never, () => true, () => false);
  return <Donation key={String(client)} draft={client ? readDraft() : null} {...props} />;
}

function Donation({ draft, ...props }: Props & { draft: Draft | null }) {
  const { labels, stop, publishableKey } = props;
  const [phase, setPhase] = useState<Phase>(() => (draft?.secret ? { at: "unknown", secret: draft.secret, receipt: receiptOf(draft) } : { at: "form", round: 0, draft }));

  /** What became of the payment. Only one known not to have gone through may be tried again. */
  const settled = (s: Settled, secret: string, receipt: Receipt | null) => {
    const last = readDraft();
    if (s.outcome === "succeeded" || s.outcome === "processing") {
      saveDraft(null);
      return setPhase({ at: "done", processing: s.outcome === "processing", receipt });
    }
    if (s.outcome === "unknown") {
      if (last) saveDraft({ ...last, secret });
      return setPhase({ at: "unknown", secret, receipt });
    }
    // unpaid after all. A canceled intent cannot be paid, and the same try would get it back.
    const kept: Draft | null = last ? { ...last, secret: undefined, attempt: s.outcome === "canceled" ? newAttempt() : last.attempt } : null;
    saveDraft(kept);
    setPhase({ at: "form", round: Date.now(), draft: kept, refused: s.message ?? labels.unpaid });
  };

  if (phase.at === "unknown") return <UnknownPayment publishableKey={publishableKey} secret={phase.secret} labels={labels} onSettled={(s) => settled(s, phase.secret, phase.receipt)} />;

  if (phase.at === "done") {
    const r = phase.receipt;
    const monthly = r?.plan === "monthly";
    return (
      <Panel
        testId="donate-done"
        icon={phase.processing ? "clock" : "heart"}
        title={phase.processing ? labels.processingTitle : labels.doneTitle}
        actions={
          <>
            {phase.processing ? null : <Button onClick={() => setPhase({ at: "form", round: Date.now(), draft: null })}>{labels.again}</Button>}
            <TextLink look="action" href="/aktove">{labels.doneActs}</TextLink>
          </>
        }
      >
        <p>{phase.processing ? labels.processing : r ? fill(monthly ? labels.doneMonthly : labels.doneOnce, { amount: formatEur(r.cents), email: r.email }) : labels.doneText}</p>
        {monthly && stop ? <p><TextLink href={stop}>{labels.stopLink}</TextLink></p> : null}
      </Panel>
    );
  }
  return <CardForm key={phase.round} {...props} draft={phase.draft} refused={phase.refused} onSettled={settled} />;
}

type Failure = { reason: ErrorReason; retryAfter?: number; title?: string };

function CardForm({ publishableKey, labels, github, draft, refused, onSettled }: Props & { draft: Draft | null; refused?: string; onSettled: (s: Settled, secret: string, receipt: Receipt) => void }) {
  const [plan, setPlan] = useState<Plan>(draft?.plan ?? "once");
  const [picked, setPicked] = useState<number | null>(draft ? draft.picked : 10);
  const [other, setOther] = useState(draft?.other ?? "");
  const [email, setEmail] = useState(draft?.email ?? "");
  const [attempt, setAttempt] = useState(() => draft?.attempt ?? "");
  const [busy, setBusy] = useState(false);
  const [card, setCard] = useState<"loading" | "ready" | "failed">("loading");
  /** Which mounting of the Payment Element this is; „Опитайте отново“ starts the next. */
  const [mounting, setMounting] = useState(0);
  const [wrong, setWrong] = useState<{ amount?: string; email?: string; card?: string }>(refused ? { card: refused } : {});
  const [failure, setFailure] = useState<Failure | null>(null);
  const stripe = useRef<Stripe | null>(null);
  const elements = useRef<StripeElements | null>(null);
  const mount = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  /** Held from submit to answer: `busy` reaches the handler only with the next render. */
  const lock = useRef(false);
  const cardId = useId();

  const cents = other ? parseCents(other) : picked !== null ? picked * 100 : null;
  const mode = plan === "monthly" ? "subscription" : "payment";

  // Load Stripe.js (once per page) and mount a fresh Payment Element.
  useEffect(() => {
    let gone = false;
    let mounted: ReturnType<typeof mountPaymentElement> | null = null;
    const failed = () => {
      if (!gone) setCard((c) => (c === "ready" ? c : "failed"));
    };
    const late = window.setTimeout(failed, LOAD_MS);
    (async () => {
      const s = await loadStripe(publishableKey, { locale: "bg" }).catch(() => null);
      if (gone) return;
      if (!s || !mount.current) return failed();
      mounted = mountPaymentElement(s, mount.current, window.location.origin, appearance(), {
        ready: () => {
          window.clearTimeout(late);
          if (!gone) setCard("ready");
        },
        loaderror: failed,
      });
      stripe.current = s;
      elements.current = mounted.elements;
    })();
    // the reader switches between light and dark: the frame follows
    const theme = new MutationObserver(() => void elements.current?.update({ appearance: appearance() }));
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      gone = true;
      window.clearTimeout(late);
      theme.disconnect();
      mounted?.destroy();
      elements.current = null;
    };
  }, [publishableKey, mounting]);

  useEffect(() => {
    if (cents !== null) void elements.current?.update({ mode, amount: cents });
  }, [mode, cents, card]);

  const focus = (name: string) => form.current?.querySelector<HTMLElement>(`[name="${name}"]`)?.focus();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (lock.current) return;
    const to = email.trim();
    const bad = { ...(cents === null ? { amount: labels.errorAmount } : {}), ...(validEmail(to) ? {} : { email: labels.errorEmail }) };
    setWrong(bad);
    setFailure(null);
    if (cents === null || !validEmail(to)) return focus(cents === null ? "amount" : "email");
    const s = stripe.current;
    const els = elements.current;
    if (!s || !els || card !== "ready") return;
    lock.current = true;
    setBusy(true);
    try {
      // Stripe checks the card fields first and says what is wrong in them, in Bulgarian.
      const checked = await els.submit().catch(() => null);
      if (!checked) return setFailure({ reason: "failed" });
      if (checked.error) return setWrong({ card: checked.error.message ?? labels.unpaid });

      const id = attempt || newAttempt();
      setAttempt(id);
      const kept: Draft = { plan, picked, other, email: to, attempt: id };
      saveDraft(kept);
      const r = await call<{ clientSecret?: string; error?: string }>(
        "/api/donate/intent",
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan, amount: cents / 100, email: to, attempt: id }) },
        { timeoutMs: INTENT_MS },
      );
      // until the browser confirms, nothing is charged: every failure up to here is safe to repeat
      if (!r.ok) return setFailure({ reason: r.reason === "offline" ? "offline" : r.reason === "timeout" ? "timeout" : r.reason === "rate-limited" ? "limited" : navigator.onLine ? "failed" : "offline", retryAfter: r.retryAfter });
      if (r.status === 429) return setFailure({ reason: "limited", retryAfter: r.retryAfter ?? 60 });
      const secret = r.data.clientSecret;
      if (r.status >= 400 || !secret) {
        if (r.data.error === "amount" || r.data.error === "email") {
          setWrong(r.data.error === "amount" ? { amount: labels.errorAmount } : { email: labels.errorEmail });
          return focus(r.data.error);
        }
        return setFailure({ reason: r.status === 503 ? "unavailable" : "failed" });
      }

      // from here on a lost answer may be a paid one: a reload finds the same payment, not a new form
      saveDraft({ ...kept, secret });
      const confirmed = await s
        .confirmPayment({
          elements: els,
          clientSecret: secret,
          confirmParams: {
            return_url: `${window.location.origin}/podkrepa/blagodarim`,
            payment_method_data: { billing_details: { email: to } },
          },
          redirect: "if_required",
        })
        .catch(() => null);
      const result = await settle(s, secret, confirmed);
      if (result.outcome === "unpaid") {
        // a declined card: the form, the card fields and the same payment stay
        saveDraft(kept);
        return setWrong({ card: result.message ?? labels.unpaid });
      }
      onSettled(result, secret, { plan, cents, email: to });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const alert = (text: string | undefined) => (text ? <span role="alert">{text}</span> : undefined);
  const give = fill(plan === "monthly" ? labels.giveMonthly : labels.give, { amount: cents !== null ? formatEur(cents) : "" }).replace(/ {2,}/g, " ").trim();

  return (
    <form ref={form} onSubmit={submit} noValidate className="max-w-[40rem]" data-testid="donate-form">
      <Card>
        <div className="grid grid-cols-1 gap-6">
          <ChoiceGroup legend={labels.plan}>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {(["once", "monthly"] as const).map((p) => (
                <Radio key={p} box name="plan" value={p} checked={plan === p} disabled={busy} onChange={() => setPlan(p)} hint={p === "monthly" ? labels.monthlyHint : undefined}>{labels[p]}</Radio>
              ))}
            </div>
          </ChoiceGroup>

          <div className="grid grid-cols-1 gap-4">
            <ChoiceGroup legend={labels.amount}>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {SUGGESTED_EUR.map((a) => (
                  <Radio
                    key={a}
                    box
                    name="picked"
                    value={a}
                    checked={!other && picked === a}
                    disabled={busy}
                    onChange={() => {
                      setPicked(a);
                      setOther("");
                      setWrong((w) => ({ ...w, amount: undefined }));
                    }}
                  >
                    {formatEur(a * 100)}
                  </Radio>
                ))}
              </div>
            </ChoiceGroup>
            <Field label={labels.other} error={alert(wrong.amount)}>
              {(ids) => (
                <Input
                  {...ids}
                  name="amount"
                  inputMode="decimal"
                  autoComplete="off"
                  className="max-w-[12rem]"
                  value={other}
                  disabled={busy}
                  onChange={(e) => {
                    setOther(e.target.value.replace(/[^\d.,]/g, "").slice(0, 8));
                    setPicked(null);
                    setWrong((w) => ({ ...w, amount: undefined }));
                  }}
                />
              )}
            </Field>
          </div>

          <Field label={labels.email} error={alert(wrong.email)}>
            {(ids) => (
              <Input
                {...ids}
                type="email"
                name="email"
                autoComplete="email"
                required
                maxLength={254}
                value={email}
                disabled={busy}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setWrong((w) => ({ ...w, email: undefined }));
                }}
              />
            )}
          </Field>

          <div role="group" aria-labelledby={cardId}>
            <p id={cardId} className="mb-1.5 text-small font-semibold">{labels.card}</p>
            {card === "failed" ? (
              <ErrorState
                inline
                title={labels.errorLoad}
                onRetry={() => {
                  setCard("loading");
                  setMounting((n) => n + 1);
                }}
              >
                {labels.errorLoadText}
                {github ? <> <TextLink href={github}>{labels.github}</TextLink></> : null}
              </ErrorState>
            ) : null}
            {/* the node stays: a late frame can still arrive in it */}
            <div className={card === "failed" ? "hidden" : card === "loading" ? "relative min-h-44" : undefined}>
              {card === "loading" ? <div className="absolute inset-0"><SkeletonBlock count={5} label={labels.loadingCard} /></div> : null}
              <div key={mounting} ref={mount} data-testid="card-fields" />
            </div>
            {wrong.card ? <div role="alert"><FieldError>{wrong.card}</FieldError></div> : null}
          </div>

          <div>
            {failure ? (
              <div className="mb-4">
                <ErrorState inline reason={failure.reason} retryAfter={failure.retryAfter} onRetry={() => form.current?.requestSubmit()}>{labels.notCharged}</ErrorState>
              </div>
            ) : null}
            <Button type="submit" variant="primary" size="lg" className="max-sm:w-full" disabled={card !== "ready"} state={busy ? "pending" : "idle"} stateLabel={labels.busy}>{give}</Button>
            <p className="mt-3 text-small text-ink-2">{busy ? labels.bank : labels.cardNote}</p>
          </div>
        </div>
      </Card>
    </form>
  );
}
