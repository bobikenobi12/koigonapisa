// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { TextLink } from "@/components/ui/link";
import { SkeletonBlock } from "@/components/ui/states";
import { Whole } from "@/components/ui/whole";
import { ACCOUNT_CHANGED, loadWho, type Who } from "@/lib/account-client";
import { signInHref, type SignInView } from "@/lib/back-to";
import { emailStep, fieldOf, type EmailResult, type EmailStep } from "@/lib/email-client";
import { GoogleButton } from "./google-button";
import { PasskeyButton } from "./passkey-button";
import { WaitError } from "./wait-error";

/** The place of the form, kept while we ask who is signed in: nothing under it moves. */
const HEIGHT: Record<SignInView, [plain: string, google: string]> = { in: ["min-h-[29.5rem]", "min-h-[33rem]"], new: ["min-h-[26.5rem]", "min-h-[32.5rem]"], reset: ["min-h-[14rem]", "min-h-[14rem]"] };

/**
 * /vlizane: an e-mail and a password, or a passkey; a new profile; a new password. The last two go on with
 * the code from the letter, on the same page. What the server answers is the same whether or not an address
 * has a profile, and so is what is said here. Whoever is signed in goes on to where they came from.
 */
export function SignIn({ view, back, offer, google }: { view: SignInView; back?: string; offer: { signUp: boolean; mail: boolean; google: boolean }; /** What came of „Вход с Google“, when it did not work. */ google?: "cancelled" | "closed" | "password" | "failed" }) {
  const t = useTranslations("signin");
  const ta = useTranslations("account");
  const router = useRouter();
  const [who, setWho] = useState<Who>({ at: "loading" });
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<Extract<EmailResult, { ok: false }>>();
  const [shown, setShown] = useState(false);
  /** A letter is on its way: what it was asked with, kept here only, to ask for another. */
  const [asked, setAsked] = useState<Extract<EmailStep, { email: string }>>();
  const [again, setAgain] = useState(false);
  const working = useRef(false);

  useEffect(() => {
    let live = true;
    void loadWho().then((now) => {
      if (live) setWho(now);
    });
    return () => {
      live = false;
    };
  }, []);

  // what is wrong stands under its field: go there, so that it is also read aloud
  useEffect(() => {
    if (wrong && wrong.error !== "rate" && fieldOf(wrong.error)) document.querySelector<HTMLElement>(`main form [name="${fieldOf(wrong.error)}"]`)?.focus();
  }, [wrong]);

  const inside = who.at === "known" && who.view.signedIn;
  useEffect(() => {
    if (inside && back && view !== "reset") router.replace(back);
  }, [inside, back, view, router]);

  const entered = async () => {
    window.dispatchEvent(new Event(ACCOUNT_CHANGED));
    setWho(await loadWho());
    if (view === "reset") router.replace(back ?? "/vlizane");
  };
  const run = async (body: EmailStep): Promise<boolean> => {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    setWrong(undefined);
    setAgain(false);
    const r = await emailStep(body);
    working.current = false;
    setBusy(false);
    if (!r.ok) setWrong(r);
    return r.ok;
  };
  const submit = (e: FormEvent<HTMLFormElement>, then: (f: (name: string) => string) => Promise<void>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    void then((name) => String(data.get(name) ?? ""));
  };
  const ask = async (body: Extract<EmailStep, { email: string }>) => {
    if (await run(body)) setAsked(body);
  };

  if (who.at === "loading" || (inside && back && view !== "reset")) return <div className={HEIGHT[view][offer.google ? 1 : 0]}><SkeletonBlock count={3} label={ta("checking")} /></div>;
  if (inside && view !== "reset")
    return (
      <div className="grid grid-cols-1 gap-5">
        <p role="status" className="flex items-start gap-2 text-item"><Icon name="check" className="mt-1 text-blue" />{t("inside")}</p>
        <div className="flex flex-wrap gap-2.5">
          <ButtonLink href="/dobavki" variant="primary">{t("toAddins")}</ButtonLink>
          <ButtonLink href="#profil">{ta("title")}</ButtonLink>
        </div>
      </div>
    );

  const at = wrong && wrong.error !== "rate" ? fieldOf(wrong.error) : undefined;
  const errorAt = (field: "email" | "password" | "code") => (wrong && wrong.error !== "rate" && at === field ? t(`errors.${wrong.error}`) : undefined);
  const said = !wrong || at ? null : wrong.error === "rate" ? <WaitError seconds={wrong.retryAfter} /> : <ErrorState inline reason={wrong.error === "offline" ? "offline" : "failed"} title={t(`errors.${wrong.error}`)} />;
  const send = (label: ReactNode) => (
    <div><Button type="submit" variant="primary" size="lg" state={busy ? "pending" : "idle"} stateLabel={ta("waiting")}>{label}</Button></div>
  );
  const email = (
    <Field label={t("email")} error={errorAt("email")}>
      {(ids) => <Input {...ids} name="email" type="email" required maxLength={254} autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} />}
    </Field>
  );
  const password = (fresh: boolean) => (
    <div className="grid grid-cols-1 gap-2">
      <Field label={t(view === "reset" ? "newPassword" : "password")} hint={fresh ? t("rule") : undefined} error={errorAt("password")}>
        {(ids) => <Input {...ids} name="password" type={shown ? "text" : "password"} required minLength={fresh ? 12 : undefined} maxLength={200} autoComplete={fresh ? "new-password" : "current-password"} autoCapitalize="none" spellCheck={false} />}
      </Field>
      <Checkbox checked={shown} onChange={(e) => setShown(e.currentTarget.checked)}>{t("show")}</Checkbox>
    </div>
  );

  if (asked)
    return (
      <form
        key="code"
        method="post"
        className="grid grid-cols-1 gap-5"
        onSubmit={(e) =>
          submit(e, async (f) => {
            const code = f("code");
            if (await run(view === "reset" ? { step: "new-password", code, password: f("password") } : { step: "confirm", code })) await entered();
          })
        }
      >
        <p role="status"><Whole>{t(view === "reset" ? "sentReset" : "sent", { email: asked.email.trim() })}</Whole></p>
        {said}
        <Field label={t("code")} error={errorAt("code")}>
          {(ids) => <Input {...ids} name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={12} pattern="[0-9 ]{6,12}" autoFocus spellCheck={false} />}
        </Field>
        {view === "reset" ? password(true) : null}
        {send(t(view === "reset" ? "save" : "confirm"))}
        <div className="-ml-2.5 flex flex-wrap items-center gap-x-4">
          <Button variant="quiet" disabled={busy} onClick={() => void run(asked).then((ok) => setAgain(ok))}>{t("again")}</Button>
          <Button variant="quiet" disabled={busy} onClick={() => { setAsked(undefined); setWrong(undefined); setAgain(false); }}>{t("otherEmail")}</Button>
        </div>
        {again ? <p role="status" className="text-small text-ink-2">{t("sentAgain")}</p> : null}
      </form>
    );

  if (view === "new" || view === "reset")
    return (
      <div className="grid grid-cols-1 gap-7">
      <form key="ask" method="post" className="grid grid-cols-1 gap-5" onSubmit={(e) => submit(e, async (f) => ask(view === "new" ? { step: "sign-up", email: f("email"), password: f("password") } : { step: "reset", email: f("email") }))}>
        {said}
        {email}
        {view === "new" ? password(true) : null}
        {view === "new" ? <p className="text-small text-ink-2">{t.rich("terms", { terms: (c) => <TextLink href="/usloviya">{c}</TextLink>, privacy: (c) => <TextLink href="/poveritelnost">{c}</TextLink> })}</p> : null}
        {send(t(view === "new" ? "create" : "sendCode"))}
        <p><TextLink look="action" href={signInHref("in", back)}>{t("toSignIn")}</TextLink></p>
      </form>
      {view === "new" && offer.google ? <div className="border-t border-rule pt-6"><GoogleButton back={back} /></div> : null}
      </div>
    );

  const passkeyDone = () => void entered();
  return (
    <div className="grid grid-cols-1 gap-7">
      {google && !wrong ? google === "cancelled" ? <p role="status" className="text-ink-2">{t("googleErrors.cancelled")}</p> : <ErrorState inline title={t(`googleErrors.${google}`)} /> : null}
      <form key="in" method="post" className="grid grid-cols-1 gap-5" onSubmit={(e) => submit(e, async (f) => { if (await run({ step: "sign-in", email: f("email"), password: f("password") })) await entered(); })}>
        {said}
        {email}
        {password(false)}
        {send(t("signIn"))}
        {offer.mail ? <p><TextLink look="action" href={signInHref("reset", back)}>{t("forgot")}</TextLink></p> : null}
      </form>
      <div className="grid grid-cols-1 gap-3 border-t border-rule pt-6">
        {offer.google ? <GoogleButton back={back} /> : null}
        <PasskeyButton kind="login" label={ta("login")} onDone={passkeyDone} onUnsure={passkeyDone} />
        {offer.signUp ? null : <PasskeyButton kind="create" label={ta("create")} onDone={passkeyDone} onUnsure={passkeyDone} />}
      </div>
      {offer.signUp ? <p>{t("noProfile")} <TextLink look="action" href={signInHref("new", back)}>{t("create")}</TextLink></p> : null}
    </div>
  );
}
