// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorState } from "@/components/ui/error-state";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { Rows } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { Disclosure } from "@/components/ui/navigation";
import { SkeletonBlock } from "@/components/ui/states";
import { ACCOUNT_CHANGED, RATE_WINDOW, believe, loadWho, runOp, type Note, type Who } from "@/lib/account-client";
import type { AccountOp } from "@/lib/account-ops";
import { avatarLetter, bgDate, opensAccount } from "@/lib/account-view";
import { publishWho } from "@/lib/who-store";
import { PasskeyButton } from "./passkey-button";
import { WaitError } from "./wait-error";
import { Whole } from "@/components/ui/whole";

/**
 * The profile in the top bar (docs/DESIGN.md „Navigation“): an avatar that opens a dialog: signed
 * out, it leads to /vlizane, takes a passkey and shows the way to the КЕП; signed in, the
 * passkeys, sign out, delete. Only with the forum on may a reader make one here, and give it a
 * name. A link to `#profil` on any page opens it too (the old URLs redirect to `/#profil`). Who is
 * signed in comes from /api/account after load, so no page reads the session cookie and pages stay
 * cacheable. While that is not known, or could not be asked, the dialog says so and offers neither a
 * sign-in nor a new profile (lib/account-client.ts holds the rules).
 */
export function AccountMenu() {
  const t = useTranslations("account");
  const router = useRouter();
  const [who, setWho] = useState<Who>({ at: "loading" });
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<Note>();
  /** What is running: its own button says so, the others wait. */
  const [busy, setBusy] = useState<string>();
  const [confirming, setConfirming] = useState<string>();
  const working = useRef(false);

  const load = useCallback(async (changed = false) => {
    const now = await loadWho();
    setWho((before) => believe(before, now, changed));
  }, []);

  // who is signed in: asked once after load, answered off the effect's own turn
  useEffect(() => {
    let live = true;
    void loadWho().then((now) => {
      if (live) setWho((before) => believe(before, now, false));
    });
    return () => {
      live = false;
    };
  }, []);

  // the pages' own controls for whoever is signed in („Следете“) read it from here
  useEffect(() => publishWho(who), [who]);

  // someone signed in on the page itself (/dostup, /svurzhi)
  useEffect(() => {
    const again = () => void load(true);
    window.addEventListener(ACCOUNT_CHANGED, again);
    return () => window.removeEventListener(ACCOUNT_CHANGED, again);
  }, [load]);

  // `#profil` (and the old `#vhod`) opens the dialog, on arrival and on a click on such a link
  useEffect(() => {
    const check = () => {
      if (!opensAccount(window.location.hash)) return;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setOpen(true);
    };
    // on arrival too, but off the effect's own turn
    void Promise.resolve().then(check);
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, []);

  const close = () => setOpen(false);

  /** After a sign-in: the new state here, and the page's server parts redrawn. */
  const changed = async () => {
    await load(true);
    router.refresh();
  };

  const retry = async () => {
    if (working.current) return;
    working.current = true;
    setBusy("look");
    await load();
    working.current = false;
    setBusy(undefined);
  };

  const act = async (op: AccountOp, name: string = op.op) => {
    if (working.current) return;
    working.current = true;
    setBusy(name);
    setNote(undefined);
    setConfirming(undefined);
    const r = await runOp(op);
    working.current = false;
    setBusy(undefined);
    if (r.who) {
      const now = r.who;
      setWho((before) => believe(before, now, true));
      router.refresh();
    }
    setNote(r.note);
    setConfirming(r.confirmPasskey);
  };

  const view = who.at === "known" ? who.view : undefined;
  const signedIn = view?.signedIn === true;
  const letter = avatarLetter(view);
  const label = signedIn || who.at !== "known" ? t("title") : t("signInTitle");
  const button = (name: string) => ({ disabled: busy !== undefined && busy !== name, state: busy === name ? ("pending" as const) : ("idle" as const) });

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          if (who.at === "unknown") void retry();
        }}
        aria-haspopup="dialog"
        aria-label={label}
        title={label}
        data-testid="account-open"
        data-in={signedIn}
        data-js=""
        className="k-avatar"
      >
        <span>{letter ?? <Icon name="user" />}</span>
      </button>
      {/* the header's buttons that do nothing then; the footer says so of the profile */}
      <noscript><style>{"[data-js]{display:none!important}"}</style></noscript>
      <Dialog
        open={open}
        sheet
        title={label}
        onClose={() => {
          setOpen(false);
          setNote(undefined);
          setConfirming(undefined);
        }}
      >
        <div className="grid grid-cols-1 gap-5">
          {!note ? null : note.key === "rate" ? (
            <WaitError seconds={note.retryAfter ?? RATE_WINDOW} />
          ) : note.good ? (
            <p role="status" className="flex items-start gap-2"><Icon name="check" className="mt-1 text-blue" />{t(`note.${note.key}`)}</p>
          ) : (
            <ErrorState inline reason={note.key === "offline" ? "offline" : "failed"} title={t(`note.${note.key}`)} />
          )}
          {who.at === "loading" || (who.at === "unknown" && busy === "look") ? (
            <SkeletonBlock count={3} label={t("checking")} />
          ) : who.at === "unknown" ? (
            who.retryAfter ? (
              <WaitError seconds={who.retryAfter} onRetry={() => void retry()} />
            ) : (
              <ErrorState inline title={t("unknown")} onRetry={() => void retry()} />
            )
          ) : !view?.signedIn ? (
            <>
              {!view?.configured ? (
                <p className="text-ink-2">{t("notConfigured")}</p>
              ) : (
                <>
                  <div><ButtonLink href="/vlizane" variant="primary" size="lg" onClick={close}>{t("signIn")}</ButtonLink></div>
                  <PasskeyButton kind="login" label={t("login")} onDone={() => void changed()} onUnsure={() => void changed()} />
                  {view.forum ? (
                    <div>
                      <PasskeyButton kind="create" label={t("create")} onDone={() => void changed()} onUnsure={() => void changed()} />
                      <p className="mt-1.5 text-small text-ink-2">{t("createHint")}</p>
                    </div>
                  ) : null}
                </>
              )}
              <section aria-labelledby="account-kep" className="border-t border-rule pt-4">
                <h3 id="account-kep" className="text-item">{t("kepTitle")}</h3>
                <p className="mb-3 mt-1 text-ink-2">{t("kepText")}</p>
                <ButtonLink href="/za-yuristi" icon="seal" onClick={close}>{t("kepLink")}</ButtonLink>
              </section>
            </>
          ) : (
            <>
              <div>
                {view.lawyer ? (
                  <p className="flex items-start gap-2 text-item"><Icon name="seal" className="mt-0.5 text-blue" /><span><Whole>{t("lawyer", { id: view.lawyer })}</Whole></span></p>
                ) : null}
                {view.id ? <p className={view.lawyer ? "mt-1 text-small text-ink-2" : "text-item"}><Whole>{t("you", { id: view.name ? `${view.name} (${view.id})` : view.id })}</Whole></p> : null}
                <p className="mt-2">
                  {view.lawyer ? null : `${t("notLawyer")} `}
                  <TextLink href="/za-yuristi" look="action" onClick={close}>{t(view.lawyer ? "toProblems" : "kepLink")}</TextLink>
                </p>
                {view.access && !view.free ? <p className="mt-2"><TextLink href="/sledeni" prefetch={false} look="action" onClick={close}>{t("follow.page")}</TextLink></p> : null}
              </div>

              {view.email ? (
                <section aria-labelledby="account-email">
                  <h3 id="account-email" className="mb-1 text-item">{t("emailTitle")}</h3>
                  <p><TextLink look="action" href="/vlizane?vid=parola" onClick={close}>{t("changePassword")}</TextLink></p>
                </section>
              ) : null}

              {view.id ? (
                <section aria-labelledby="account-keys">
                  <h3 id="account-keys" className="mb-1 text-item">{t("passkeys")}</h3>
                  {view.passkeys.length ? (
                    <Rows tight>
                      {view.passkeys.map((p) => (
                        <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                          <span>{t("passkeyItem", { date: bgDate(p.created) })} <span className="text-small text-ink-3">{p.id.slice(0, 8)}</span></span>
                          {confirming === p.id ? null : (
                            <Button size="sm" variant="quiet" icon="bin" className="max-sm:-ml-2.5" aria-label={`${t("passkeyRemove")}: ${t("passkeyItem", { date: bgDate(p.created) })}`} stateLabel={t("waiting")} {...button(p.id)} onClick={() => void act({ op: "drop-passkey", id: p.id }, p.id)}>{t("passkeyRemove")}</Button>
                          )}
                          {confirming === p.id ? (
                            <div role="alert" className="grid w-full grid-cols-1 gap-2">
                              <p>{t("lastPasskeyLawyer")}</p>
                              <div className="flex flex-wrap gap-2">
                                <Button size="sm" variant="danger" stateLabel={t("waiting")} {...button("confirm")} onClick={() => void act({ op: "drop-passkey", id: p.id, confirm: true }, "confirm")}>{t("passkeyRemoveConfirm")}</Button>
                                <Button size="sm" onClick={() => setConfirming(undefined)}>{t("cancel")}</Button>
                              </div>
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </Rows>
                  ) : null}
                  {view.passkeys.length < 2 && !view.email ? <p className="my-2 text-small text-ink-2">{t(view.passkeys.length ? "secondKey" : "noPasskey")}</p> : null}
                  <div className="mt-3"><PasskeyButton kind="add" label={t("add")} onDone={() => void changed()} onUnsure={() => void changed()} /></div>
                </section>
              ) : null}

              {view.id && !view.access ? <p><TextLink href="/dostup" look="action" onClick={close}>{t("toAccess")}</TextLink></p> : null}

              {view.devices?.length ? (
                <section aria-labelledby="account-devices">
                  <h3 id="account-devices" className="mb-1 text-item">{t("devices")}</h3>
                  <Rows tight>
                    {view.devices.map((d) => {
                      const name = `${t(`client.${d.client}`)}${d.label ? `, ${d.label}` : ""}`;
                      return (
                        <li key={d.id} data-testid="device" className="flex items-center justify-between gap-x-4">
                          <span className="min-w-0 [overflow-wrap:anywhere]">{name} <span className="text-small text-ink-3">{t("deviceUsed", { date: bgDate(d.last) })}</span></span>
                          <Button size="sm" variant="quiet" icon="bin" className="shrink-0" aria-label={`${t("deviceEnd")}: ${name}`} stateLabel={t("waiting")} {...button(d.id)} onClick={() => void act({ op: "drop-device", id: d.id }, d.id)}>{t("deviceEnd")}</Button>
                        </li>
                      );
                    })}
                  </Rows>
                </section>
              ) : null}

              {view.forum ? (
                <form
                  className="grid grid-cols-1 gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act({ op: "name", name: String(new FormData(e.currentTarget).get("name") ?? "") });
                  }}
                >
                  <Field label={t("nameTitle")} hint={<Whole>{t("nameLede", { id: view.id ?? "" })}</Whole>}>
                    {(ids) => (
                      <div className="flex flex-wrap items-center gap-2">
                        <Input key={view.name ?? ""} {...ids} name="name" defaultValue={view.name ?? ""} maxLength={40} autoComplete="nickname" className="min-w-0 flex-1 basis-48" />
                        <Button type="submit" stateLabel={t("saving")} {...button("name")}>{t("nameSave")}</Button>
                      </div>
                    )}
                  </Field>
                  {view.name ? <div className="-ml-2.5"><Button size="sm" variant="quiet" stateLabel={t("waiting")} {...button("unname")} onClick={() => void act({ op: "name", name: "" }, "unname")}>{t("nameRemove")}</Button></div> : null}
                </form>
              ) : null}

              <div className="border-t border-rule pt-4">
                <Button data-testid={busy === "sign-out" ? "pending" : "sign-out"} stateLabel={t("waiting")} {...button("sign-out")} onClick={() => void act({ op: "sign-out" })}>{t("signOut")}</Button>
              </div>

              {view.id ? (
                <Disclosure summary={t("deleteTitle")}>
                  <form
                    className="grid grid-cols-1 gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void act({ op: "delete", confirm: true });
                    }}
                  >
                    <p className="text-ink-2">{t("deleteLede")}</p>
                    <Checkbox name="confirm" required>{t("deleteConfirm")}</Checkbox>
                    <div><Button type="submit" variant="danger" icon="bin" stateLabel={t("deleting")} {...button("delete")}>{t("delete")}</Button></div>
                  </form>
                </Disclosure>
              ) : null}
            </>
          )}
        </div>
      </Dialog>
    </>
  );
}
