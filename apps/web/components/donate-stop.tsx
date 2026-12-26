// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useState } from "react";
import { Link } from "@/i18n/navigation";
import { validEmail } from "@/lib/donation";

export interface StopLabels {
  lede: string;
  email: string;
  send: string;
  sending: string;
  sent: string;
  confirmLede: string;
  confirm: string;
  confirming: string;
  done: string;
  expired: string;
  again: string;
  errorEmail: string;
  error: string;
}

type State = "idle" | "busy" | "sent" | "done" | "expired";

const post = (url: string, body: object) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/**
 * /podkrepa/sprete: without a token, asks for the e-mail and has a stop link mailed
 * (app/api/donate/cancel); with one (the mailed link), a single button that stops the monthly
 * donation (app/api/donate/cancel/confirm). Opening the link alone changes nothing.
 */
export function DonateStop({ token, labels, errorBusy }: { token: string | null; labels: StopLabels; errorBusy: string }) {
  const [state, setState] = useState<State>("idle");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  const fail = (r: Response | null) => {
    setState("idle");
    setError(r?.status === 429 ? errorBusy : labels.error);
  };

  if (state === "sent" || state === "done" || state === "expired") {
    return (
      <div role="status" className="mt-8 max-w-xl">
        <p className="text-[17px]">{state === "sent" ? labels.sent : state === "done" ? labels.done : labels.expired}</p>
        {state === "expired" ? (
          <Link href="/podkrepa/sprete" className="mt-5 inline-flex ui-btn">
            {labels.again}
          </Link>
        ) : null}
      </div>
    );
  }

  if (token) {
    const confirm = async () => {
      if (state === "busy") return;
      setState("busy");
      setError(null);
      const r = await post("/api/donate/cancel/confirm", { token }).catch(() => null);
      if (r?.ok) return setState("done");
      const body = (await r?.json().catch(() => ({}))) as { error?: string } | undefined;
      if (body?.error === "token") return setState("expired");
      fail(r);
    };
    return (
      <div className="mt-8 max-w-xl">
        <p className="text-[17px] text-text-secondary">{labels.confirmLede}</p>
        <button type="button" onClick={confirm} disabled={state === "busy"} className="mt-6 ui-btn ui-btn--primary ui-btn--lg">
          {state === "busy" ? labels.confirming : labels.confirm}
        </button>
        {error ? (
          <p role="alert" className="ui-field-error">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state === "busy") return;
    const to = email.trim();
    if (!validEmail(to)) return setError(labels.errorEmail);
    setState("busy");
    setError(null);
    const r = await post("/api/donate/cancel", { email: to }).catch(() => null);
    if (r?.ok) return setState("sent");
    if (r?.status === 400) {
      setState("idle");
      return setError(labels.errorEmail);
    }
    fail(r);
  };
  return (
    <form onSubmit={send} noValidate className="mt-8 max-w-xl">
      <p className="text-[17px] text-text-secondary">{labels.lede}</p>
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
            setError(null);
          }}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "stop-error" : undefined}
          className="mt-1 ui-input ui-input--lg w-full"
        />
      </label>
      {error ? (
        <p id="stop-error" role="alert" className="ui-field-error">
          {error}
        </p>
      ) : null}
      <button type="submit" disabled={state === "busy"} className="mt-6 ui-btn ui-btn--primary ui-btn--lg">
        {state === "busy" ? labels.sending : labels.send}
      </button>
    </form>
  );
}
