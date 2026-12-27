// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { ErrorState, type ErrorReason } from "@/components/ui/error-state";
import { Field, Input } from "@/components/ui/field";
import { Facts } from "@/components/ui/figure";
import { TextLink } from "@/components/ui/link";
import { call, isOnline, type Call } from "@/lib/api-client";
import { formatEur, validEmail } from "@/lib/donation";
import type { MonthlyDonation } from "@/lib/donate-cancel";
import { formatDate } from "@/lib/format";
import { fill, type StopLabels } from "./labels";
import { Panel } from "./panel";

type Failure = { reason: ErrorReason; retryAfter?: number };

/** What to say about an answer that is not a yes; null when it is one. */
function failureOf(r: Call<unknown>): Failure | null {
  if (!r.ok) return { reason: r.reason === "rate-limited" ? "limited" : r.reason === "timeout" ? "timeout" : r.reason === "offline" || !isOnline() ? "offline" : "failed", retryAfter: r.retryAfter };
  if (r.status === 429) return { reason: "limited", retryAfter: r.retryAfter ?? 60 };
  return r.status >= 400 ? { reason: "failed" } : null;
}

const post = (body: object): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

function Fail({ failure, text, busy, onRetry }: { failure: Failure; text: string; busy: boolean; onRetry: () => void }) {
  return <ErrorState inline reason={failure.reason} retryAfter={failure.retryAfter} busy={busy} onRetry={onRetry} title={failure.reason === "failed" ? text : undefined} />;
}

const Address = ({ text, address }: { text: string; address: string }) => {
  const [before, after = ""] = text.split("{address}");
  return <>{before}<TextLink href={`mailto:${address}`}>{address}</TextLink>{after}</>;
};

/** /podkrepa/sprete without a link: takes the e-mail and has a stop link mailed (app/api/donate/cancel). */
export function AskStop({ labels, address }: { labels: StopLabels; address: string }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const lock = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  if (sent)
    return (
      <Panel testId="stop-sent" icon="check" title={labels.sentTitle} actions={<Button onClick={() => setSent(null)}>{labels.other}</Button>}>
        <p>{fill(labels.sent, { email: sent })}</p>
        <p className="text-ink-2">{labels.sentHelp}</p>
        <p className="text-ink-2"><Address text={labels.write} address={address} /></p>
      </Panel>
    );

  const refuse = () => {
    setWrong(true);
    form.current?.querySelector<HTMLElement>('[name="email"]')?.focus();
  };
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (lock.current) return;
    const to = email.trim();
    setFailure(null);
    if (!validEmail(to)) return refuse();
    lock.current = true;
    setBusy(true);
    const r = await call("/api/donate/cancel", post({ email: to }));
    lock.current = false;
    setBusy(false);
    if (r.ok && r.status === 400) return refuse();
    const f = failureOf(r);
    if (f) setFailure(f);
    else setSent(to);
  };

  return (
    <form ref={form} onSubmit={send} noValidate className="grid max-w-[34rem] grid-cols-1 gap-5">
      <Field label={labels.email} error={wrong ? <span role="alert">{labels.errorEmail}</span> : undefined}>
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
              setWrong(false);
            }}
          />
        )}
      </Field>
      {failure ? <Fail failure={failure} text={labels.errorSend} busy={busy} onRetry={() => form.current?.requestSubmit()} /> : null}
      <div><Button type="submit" variant="primary" size="lg" className="max-sm:w-full" state={busy ? "pending" : "idle"} stateLabel={labels.sending}>{labels.send}</Button></div>
      <p className="text-small text-ink-2"><Address text={labels.write} address={address} /></p>
    </form>
  );
}

/**
 * /podkrepa/sprete with the mailed link: what is about to stop, and one button that stops it
 * (app/api/donate/cancel/confirm). Opening the link alone changes nothing: mail scanners open links.
 */
export function ConfirmStop({ token, donations, labels, address }: { token: string; /** null: Stripe did not answer. */ donations: MonthlyDonation[] | null; labels: StopLabels; address: string }) {
  const [state, setState] = useState<"ask" | "busy" | "expired" | { until?: string }>(donations?.length === 0 ? {} : "ask");
  const [failure, setFailure] = useState<Failure | null>(null);
  const lock = useRef(false);

  if (state === "expired") return <StopExpired labels={labels} />;
  if (typeof state === "object") {
    const nothing = donations?.length === 0;
    return (
      <Panel testId="stop-done" icon="check" level={1} focus={!nothing} title={nothing ? labels.nothingTitle : labels.doneTitle} actions={<TextLink look="action" href="/">koigonapisa.bg</TextLink>}>
        <p>{state.until ? fill(labels.doneUntil, { date: formatDate(state.until, "bg") }) : labels.done}</p>
        <p>{labels.thanks}</p>
      </Panel>
    );
  }

  const confirm = async () => {
    if (lock.current) return;
    lock.current = true;
    setState("busy");
    const r = await call<{ error?: string; until?: string }>("/api/donate/cancel/confirm", post({ token }), { timeoutMs: 45_000 });
    lock.current = false;
    if (r.ok && r.status < 400) return setState({ until: r.data.until });
    if (r.ok && r.data.error === "token") return setState("expired");
    setFailure(failureOf(r));
    setState("ask");
  };
  const busy = state === "busy";
  return (
    <div className="max-w-[40rem]">
      <h1 className="text-display">{labels.confirmTitle}</h1>
      {donations?.map((d, i) => (
        <Facts
          key={i}
          className="mt-5"
          items={[
            { key: "what", label: labels.what, value: fill(labels.donation, { amount: formatEur(d.cents) }) },
            ...(d.since ? [{ key: "from", label: labels.from, value: formatDate(d.since, "bg") }] : []),
            ...(d.until ? [{ key: "until", label: labels.until, value: formatDate(d.until, "bg") }] : []),
          ]}
        />
      ))}
      <p className="mt-5">{labels.confirmLede}</p>
      {failure && !busy ? <div className="mt-5"><Fail failure={failure} text={labels.error} busy={busy} onRetry={confirm} /></div> : null}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Button variant="danger" size="lg" onClick={confirm} state={busy ? "pending" : "idle"} stateLabel={labels.confirming}>{labels.confirm}</Button>
        <ButtonLink size="lg" href="/podkrepa">{labels.keep}</ButtonLink>
      </div>
      <p className="mt-5 text-small text-ink-2"><Address text={labels.write} address={address} /></p>
    </div>
  );
}

/** The link is older than an hour, or is not one of ours. */
export function StopExpired({ labels }: { labels: StopLabels }) {
  return (
    <Panel testId="stop-expired" icon="clock" level={1} focus={false} title={labels.expiredTitle} actions={<ButtonLink variant="primary" size="lg" href="/podkrepa/sprete">{labels.again}</ButtonLink>}>
      <p>{labels.expired}</p>
    </Panel>
  );
}
