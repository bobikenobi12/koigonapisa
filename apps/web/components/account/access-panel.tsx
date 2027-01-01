// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Field, Input } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { SkeletonBlock } from "@/components/ui/states";
import { Whole } from "@/components/ui/whole";
import { ACCOUNT_CHANGED, RATE_WINDOW, believe, loadWho, runOp, type Note, type Who } from "@/lib/account-client";
import type { AccountOp } from "@/lib/account-ops";
import { appCode } from "@/lib/codes";
import type { Client } from "@/lib/devices";
import { PasskeyButton } from "./passkey-button";
import { Subscription } from "./subscription";
import { WaitError } from "./wait-error";

/**
 * /dostup and /svurzhi (docs/ACCESS.md): sign in, give the invite code when the account has no access, and,
 * with `asked`, confirm the application that shows the code. An application's code typed for an invite code
 * is kept: with access given, its confirmation is next. Who is signed in is asked after load, as in
 * the profile dialog.
 */
export function AccessPanel({ asked }: { asked?: { code: string; client: Client } }) {
  const t = useTranslations("access");
  const ta = useTranslations("account");
  const [who, setWho] = useState<Who>({ at: "loading" });
  const [note, setNote] = useState<Note>();
  const [busy, setBusy] = useState(false);
  /** An application's code, typed where the invite code goes. */
  const [mixed, setMixed] = useState<string>();
  const [misplaced, setMisplaced] = useState(false);
  const router = useRouter();
  const working = useRef(false);

  const load = useCallback(async (changed: boolean) => {
    const now = await loadWho();
    setWho((before) => believe(before, now, changed));
    if (changed) window.dispatchEvent(new Event(ACCOUNT_CHANGED));
  }, []);
  useEffect(() => {
    let live = true;
    void loadWho().then((now) => {
      if (live) setWho(now);
    });
    return () => {
      live = false;
    };
  }, []);

  const changed = useCallback(() => load(true), [load]);

  const act = async (op: AccountOp) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNote(undefined);
    const r = await runOp(op);
    working.current = false;
    setBusy(false);
    if (r.who) {
      const now = r.who;
      setWho((before) => believe(before, now, true));
      window.dispatchEvent(new Event(ACCOUNT_CHANGED));
    }
    setNote(r.note);
  };

  const redeem = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code") ?? "");
    const app = appCode(code);
    setMisplaced(Boolean(app));
    if (app) {
      setNote(undefined);
      setMixed(app);
    } else void act({ op: "redeem", code });
  };

  const next = !asked && mixed && who.at === "known" && who.view.signedIn && who.view.access ? `/svurzhi?code=${mixed}` : undefined;
  useEffect(() => {
    if (next) router.replace(next);
  }, [next, router]);

  if (who.at === "loading" || next) return <SkeletonBlock count={3} label={ta("checking")} />;
  if (who.at === "unknown") {
    const again = () => void load(false);
    return who.retryAfter ? <WaitError seconds={who.retryAfter} onRetry={again} /> : <ErrorState inline title={ta("unknown")} onRetry={again} />;
  }
  const { view } = who;
  if (!view.signedIn || !view.id) {
    if (!view.configured) return <p className="text-ink-2">{ta("notConfigured")}</p>;
    return (
      <div className="grid grid-cols-1 gap-3">
        <PasskeyButton kind="login" label={ta("login")} primary onDone={() => void load(true)} onUnsure={() => void load(true)} />
        <PasskeyButton kind="create" label={ta("create")} onDone={() => void load(true)} onUnsure={() => void load(true)} />
      </div>
    );
  }

  const bad = note?.key === "badCode";
  const said = !note || bad ? null : note.key === "rate" ? (
    <WaitError seconds={note.retryAfter ?? RATE_WINDOW} />
  ) : note.good ? (
    <p role="status" className="flex items-start gap-2 text-item"><Icon name="check" className="mt-1 text-blue" />{ta(`note.${note.key}`)}</p>
  ) : (
    <ErrorState inline reason={note.key === "offline" ? "offline" : "failed"} title={ta(`note.${note.key}`)} />
  );
  if (note?.key === "connected") return said;

  return (
    <div className="grid grid-cols-1 gap-5">
      {said}
      {!view.access ? (
        <form onSubmit={redeem} className="grid grid-cols-1 gap-4">
          {asked ? <p className="text-item">{t("first")}</p> : null}
          <Field label={t("code")} error={misplaced ? t("notInvite") : bad ? ta("note.badCode") : undefined}>
            {(ids) => <Input {...ids} name="code" required maxLength={60} autoComplete="off" autoCapitalize="characters" spellCheck={false} />}
          </Field>
          <div><Button type="submit" variant="primary" state={busy ? "pending" : "idle"} stateLabel={ta("waiting")}>{t("redeem")}</Button></div>
        </form>
      ) : asked ? (
        <>
          <div>
            <p className="text-item">{t("asks", { client: ta(`client.${asked.client}`) })}</p>
            <p className="mt-1"><Whole>{t("compare", { code: asked.code })}</Whole></p>
            {bad ? <p role="alert" className="mt-2 text-red">{t("old")}</p> : null}
          </div>
          <div><Button variant="primary" size="lg" state={busy ? "pending" : "idle"} stateLabel={ta("waiting")} onClick={() => void act({ op: "connect", code: asked.code })}>{t("connect")}</Button></div>
        </>
      ) : (
        <p role="status" className="flex items-start gap-2 text-item"><Icon name="check" className="mt-1 text-blue" />{t("have")}</p>
      )}
      {view.billing ? <Subscription key={view.access ? "have" : "none"} onChange={changed} /> : null}
    </div>
  );
}
