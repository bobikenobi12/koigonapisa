// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import type { Appearance, Stripe, StripeElements } from "@stripe/stripe-js";
import { loadStripe } from "@stripe/stripe-js/pure";
import { useEffect, useRef, useState } from "react";
import { mountPaymentElement } from "@/lib/donate-elements";
import { recheck, settle, type Settled } from "@/lib/donate-outcome";
import { SUGGESTED_EUR, formatEur, parseCents, validEmail, type Plan } from "@/lib/donation";

export interface DonateLabels {
  once: string;
  monthly: string;
  plan: string;
  amount: string;
  other: string;
  email: string;
  card: string;
  give: string;
  giveMonthly: string;
  busy: string;
  errorAmount: string;
  errorEmail: string;
  errorStripe: string;
  errorBusy: string;
  errorLoad: string;
  doneTitle: string;
  doneText: string;
  processing: string;
  again: string;
  unknownTitle: string;
  unknownText: string;
  check: string;
  checking: string;
}

type Field = "amount" | "email" | "card" | "form";

/** The site's tokens as Stripe wants them: concrete sRGB colours (the tokens are OKLCH). */
function appearance(): Appearance {
  const css = getComputedStyle(document.documentElement);
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgb = (name: string, fallback: string) => {
    const v = css.getPropertyValue(name).trim();
    if (!v || !ctx) return fallback;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = fallback;
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return `rgb(${r}, ${g}, ${b})`;
  };
  const text = rgb("--text-primary", "#111");
  return {
    theme: "flat",
    disableAnimations: true,
    variables: {
      fontFamily: "Geist, system-ui, sans-serif",
      fontSizeBase: "15px",
      colorPrimary: rgb("--ink", "#111"),
      colorBackground: rgb("--surface", "#fff"),
      colorText: text,
      colorTextSecondary: rgb("--text-secondary", "#555"),
      colorTextPlaceholder: rgb("--text-tertiary", "#888"),
      // A refused field is marked by weight, never by hue (globals.css .ui-invalid).
      colorDanger: text,
      borderRadius: "2px",
      spacingUnit: "4px",
    },
    rules: {
      ".Input": { border: `1px solid ${rgb("--border", "#ddd")}`, boxShadow: "none", padding: "12px 14px" },
      ".Input:hover": { border: `1px solid ${rgb("--border-strong", "#bbb")}` },
      ".Input:focus": { border: `1px solid ${rgb("--text-secondary", "#555")}`, boxShadow: "none" },
      ".Input--invalid": { border: `1px solid ${text}`, boxShadow: `0 0 0 1px ${text}` },
      ".Tab": { border: `1px solid ${rgb("--border", "#ddd")}`, boxShadow: "none" },
      ".Tab--selected": { border: `1px solid ${text}`, boxShadow: "none" },
      ".Label": { fontSize: "13px", color: rgb("--text-secondary", "#555"), fontWeight: "400" },
      ".Error": { fontSize: "12.5px", fontWeight: "500" },
    },
  };
}

const newAttempt = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

type Done = "succeeded" | "processing";

/**
 * The card form on /podkrepa: amount, once or monthly, e-mail for the receipt and Stripe's Payment
 * Element (card, Apple Pay, Google Pay). Elements start without a payment (Stripe's deferred
 * intent), so amount and plan can change freely; the server creates the PaymentIntent or
 * Subscription only on submit (app/api/donate/intent). Card data stays in Stripe's frames.
 *
 * Each round of the form is its own component instance (keyed by `round`): „Дарете отново“
 * starts a new one, so the Payment Element, the try's id and any intent are all new.
 */
export function DonateForm({ publishableKey, labels }: { publishableKey: string; labels: DonateLabels }) {
  const [round, setRound] = useState(0);
  const [done, setDone] = useState<Done | null>(null);

  if (done) {
    return (
      <div role="status" className="mc-panel max-w-xl p-6">
        <p className="text-[19px] font-medium">{labels.doneTitle}</p>
        <p className="mt-2 text-[15px] text-text-secondary">{done === "processing" ? labels.processing : labels.doneText}</p>
        <button
          type="button"
          className="mt-5 ui-btn"
          onClick={() => {
            setRound((r) => r + 1);
            setDone(null);
          }}
        >
          {labels.again}
        </button>
      </div>
    );
  }
  return <CardForm key={round} publishableKey={publishableKey} labels={labels} onDone={setDone} />;
}

function CardForm({ publishableKey, labels, onDone }: { publishableKey: string; labels: DonateLabels; onDone: (d: Done) => void }) {
  const [plan, setPlan] = useState<Plan>("once");
  const [amount, setAmount] = useState("10");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<{ field: Field; text: string } | null>(null);
  const stripe = useRef<Stripe | null>(null);
  const elements = useRef<StripeElements | null>(null);
  const mount = useRef<HTMLDivElement>(null);
  const attempt = useRef(newAttempt());
  /** Held from submit to answer: `busy` reaches the handler only with the next render. */
  const lock = useRef(false);
  /** The client secret of a payment that may or may not have gone through. */
  const [unsure, setUnsure] = useState<string | null>(null);

  const cents = parseCents(amount);
  const mode = plan === "monthly" ? "subscription" : "payment";

  // Load Stripe.js (cached by Stripe.js after the first round) and mount a fresh Payment Element.
  useEffect(() => {
    let cancelled = false;
    let mounted: ReturnType<typeof mountPaymentElement> | null = null;
    (async () => {
      const s = await loadStripe(publishableKey, { locale: "bg" }).catch(() => null);
      if (cancelled) return;
      if (!s || !mount.current) return setError({ field: "card", text: labels.errorLoad });
      mounted = mountPaymentElement(s, mount.current, window.location.origin, appearance(), {
        ready: () => !cancelled && setReady(true),
        loaderror: () => !cancelled && setError({ field: "card", text: labels.errorLoad }),
      });
      stripe.current = s;
      elements.current = mounted.elements;
    })();
    return () => {
      cancelled = true;
      mounted?.destroy();
      elements.current = null;
    };
  }, [publishableKey, labels.errorLoad]);

  useEffect(() => {
    if (cents !== null) void elements.current?.update({ mode, amount: cents });
  }, [mode, cents, ready]);

  /** Shows what became of the payment. Only a payment known not to have gone through may be tried again. */
  const report = ({ outcome, message }: Settled, clientSecret: string) => {
    if (outcome === "succeeded" || outcome === "processing") return onDone(outcome);
    if (outcome === "unknown") {
      setUnsure(clientSecret);
      return setError({ field: "form", text: `${labels.unknownTitle} ${labels.unknownText}` });
    }
    setUnsure(null);
    // A canceled intent cannot be paid, and the same try would get it back.
    if (outcome === "canceled") attempt.current = newAttempt();
    setError(message ? { field: "card", text: message } : { field: "form", text: labels.errorStripe });
  };

  /** While a payment's outcome is unknown the button only asks about it; it starts no new one. */
  const check = async (clientSecret: string) => {
    const s = stripe.current;
    if (!s) return;
    lock.current = true;
    setBusy(true);
    try {
      report(await recheck(s, clientSecret), clientSecret);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lock.current) return;
    if (unsure) return void check(unsure);
    if (cents === null) return setError({ field: "amount", text: labels.errorAmount });
    const to = email.trim();
    if (!validEmail(to)) return setError({ field: "email", text: labels.errorEmail });
    const s = stripe.current;
    const els = elements.current;
    if (!s || !els) return setError({ field: "card", text: labels.errorLoad });
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      // Stripe checks the card fields first; its messages are already in Bulgarian.
      const checked = await els.submit();
      if (checked.error) return setError({ field: "card", text: checked.error.message ?? labels.errorStripe });
      const r = await fetch("/api/donate/intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, amount: cents / 100, email: to, attempt: attempt.current }),
      });
      const body = (await r.json().catch(() => ({}))) as { clientSecret?: string; error?: string };
      if (!r.ok || !body.clientSecret) {
        if (body.error === "amount") return setError({ field: "amount", text: labels.errorAmount });
        if (body.error === "email") return setError({ field: "email", text: labels.errorEmail });
        return setError({ field: "form", text: r.status === 429 ? labels.errorBusy : labels.errorStripe });
      }
      const confirmed = await s
        .confirmPayment({
          elements: els,
          clientSecret: body.clientSecret,
          confirmParams: {
            return_url: `${window.location.origin}/podkrepa/blagodarim`,
            payment_method_data: { billing_details: { email: to } },
          },
          redirect: "if_required",
        })
        .catch(() => null);
      report(await settle(s, body.clientSecret, confirmed), body.clientSecret);
    } catch {
      setError({ field: "form", text: labels.errorStripe });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const fieldError = (f: Field) =>
    error?.field === f ? (
      <p id={`donate-${f}-error`} role="alert" className="ui-field-error">
        {error.text}
      </p>
    ) : null;
  const label = (plan === "monthly" ? labels.giveMonthly : labels.give).replace("{amount}", cents !== null ? formatEur(cents) : "…");

  return (
    <form onSubmit={submit} noValidate className="mc-panel max-w-xl p-5 sm:p-6">
      <fieldset>
        <legend className="sr-only">{labels.plan}</legend>
        {/* Two equal halves that never wrap or clip their words, down to a 320 px screen. */}
        <div className="grid w-full grid-cols-2 rounded-[var(--radius-md)] border border-border p-0.5 min-[400px]:inline-grid min-[400px]:w-auto">
          {(["once", "monthly"] as const).map((p) => (
            <label
              key={p}
              className={`cursor-pointer whitespace-nowrap rounded-[var(--radius-sm)] px-3 py-1.5 text-center text-[13px] has-[:focus-visible]:outline-2 ${plan === p ? "bg-[var(--ink)] text-[var(--ink-foreground)]" : "text-text-secondary hover:text-text-primary"}`}
            >
              <input type="radio" name="plan" value={p} checked={plan === p} onChange={() => setPlan(p)} className="sr-only" />
              {labels[p]}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="mt-5">
        <legend className="sr-only">{labels.amount}</legend>
        <div className="flex flex-wrap gap-2">
          {SUGGESTED_EUR.map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={cents === a * 100}
              onClick={() => {
                setAmount(String(a));
                if (error?.field === "amount") setError(null);
              }}
              className={`h-11 min-w-[4.5rem] rounded-[var(--radius-md)] border px-4 font-mono text-[15px] tabular ${cents === a * 100 ? "border-[var(--ink)] bg-surface-muted text-text-primary" : "border-border text-text-secondary hover:border-border-strong"}`}
            >
              {a} €
            </button>
          ))}
          <label className={`flex h-11 items-center gap-2 rounded-[var(--radius-md)] border px-3 focus-within:border-[var(--text-secondary)] ${error?.field === "amount" ? "ui-invalid" : "border-border"}`}>
            <span className="text-[13px] text-text-tertiary">{labels.other}</span>
            <input
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value.replace(/[^\d.,]/g, "").slice(0, 8));
                if (error?.field === "amount") setError(null);
              }}
              aria-label={labels.amount}
              aria-invalid={error?.field === "amount"}
              aria-describedby={error?.field === "amount" ? "donate-amount-error" : undefined}
              className="w-16 bg-transparent text-right font-mono text-[15px] tabular outline-none"
            />
            <span className="font-mono text-[15px] text-text-tertiary">€</span>
          </label>
        </div>
        {fieldError("amount")}
      </fieldset>

      <label className="mt-5 block">
        <span className="text-[13px] text-text-secondary">{labels.email}</span>
        <input
          type="email"
          name="email"
          autoComplete="email"
          required
          maxLength={254}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (error?.field === "email") setError(null);
          }}
          aria-invalid={error?.field === "email"}
          aria-describedby={error?.field === "email" ? "donate-email-error" : undefined}
          className="mt-1 ui-input ui-input--lg w-full"
        />
      </label>
      {fieldError("email")}

      <div className="mt-5" aria-label={labels.card}>
        <div ref={mount} className={ready ? "" : "min-h-[180px] animate-pulse rounded-[var(--radius-md)] bg-surface-muted"} />
        {fieldError("card")}
      </div>

      <button type="submit" disabled={busy || !ready} className="mt-6 ui-btn ui-btn--primary ui-btn--lg w-full sm:w-auto">
        {unsure ? (busy ? labels.checking : labels.check) : busy ? labels.busy : label}
      </button>
      {fieldError("form")}
    </form>
  );
}
