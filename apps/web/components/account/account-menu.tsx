// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { UserRound, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import { believe, loadWho, runOp, type Note, type Who } from "@/lib/account-client";
import type { AccountOp } from "@/lib/account-ops";
import { avatarLetter, bgDate, opensAccount } from "@/lib/account-view";
import { PasskeyButton } from "./passkey-button";

/**
 * The profile in the top bar (docs/DESIGN.md „Navigation“): an avatar that opens a modal
 * <dialog> with everything /profil and /vhod had: sign in or make an account with a passkey, the
 * lawyer link, passkeys, the forum name, sign out, delete. A link to `#profil` on any page opens
 * it too (the old URLs redirect to `/#profil`). Who is signed in comes from /api/account after
 * load, so no page reads the session cookie and pages stay cacheable. While that is not known, or
 * could not be asked, the dialog says so and offers neither a sign-in nor a new account
 * (lib/account-client.ts holds the rules).
 */
export function AccountMenu() {
  const t = useTranslations("account");
  const router = useRouter();
  const [who, setWho] = useState<Who>({ at: "loading" });
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<Note>();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<string>();
  const working = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);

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

  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [open]);

  const close = () => dialog.current?.close();

  /** After a sign-in: the new state here, and the page's server parts redrawn. */
  const changed = async () => {
    await load(true);
    router.refresh();
  };

  const retry = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    await load();
    working.current = false;
    setBusy(false);
  };

  const act = async (op: AccountOp) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNote(undefined);
    setConfirming(undefined);
    const r = await runOp(op);
    working.current = false;
    setBusy(false);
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

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => {
          setOpen(true);
          if (who.at === "unknown") void retry();
        }}
        aria-haspopup="dialog"
        aria-label={label}
        title={label}
        className={`inline-flex size-8 flex-none items-center justify-center rounded-full border text-[13px] font-medium transition-colors ${signedIn ? "border-text-primary bg-text-primary text-background hover:opacity-85" : "border-border text-text-secondary hover:bg-surface-muted hover:text-text-primary"}`}
      >
        {letter ?? <UserRound className="size-4" aria-hidden="true" />}
      </button>
      {open ? (
        <dialog
          ref={dialog}
          aria-labelledby="account-h"
          onClose={() => {
            setOpen(false);
            setNote(undefined);
            setConfirming(undefined);
            button.current?.focus();
          }}
          onClick={(e) => {
            if (e.target === dialog.current) close();
          }}
          className="ui-pop mx-auto mt-[12vh] max-h-[80vh] w-[min(26rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl p-0 text-text-primary backdrop:bg-[var(--scrim,oklch(0.09_0_0/0.4))]"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 id="account-h" className="text-[15px] font-medium">{label}</h2>
            <button type="button" onClick={close} className="ui-btn ui-btn--ghost w-8 px-0" aria-label={t("close")}>
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-5 px-4 py-4 text-[14px]">
            {note ? <p role={note.good ? "status" : "alert"} className="text-text-secondary">{t(`note.${note.key}`, { minutes: note.minutes ?? 0 })}</p> : null}
            {who.at === "loading" || (who.at === "unknown" && busy) ? (
              <p role="status" data-testid="pending" className="text-text-secondary">{t("checking")}</p>
            ) : who.at === "unknown" ? (
              <div role="alert" className="space-y-3">
                <p className="text-text-secondary">{t("unknown")}</p>
                <button type="button" onClick={() => void retry()} className="ui-btn ui-btn--secondary">{t("retry")}</button>
              </div>
            ) : !view?.signedIn ? (
              <>
                <p className="text-text-secondary">{t("signInLede")}</p>
                {!view?.configured ? (
                  <p className="text-text-secondary">{t("notConfigured")}</p>
                ) : (
                  <div className="flex flex-col gap-4">
                    <PasskeyButton kind="login" label={t("login")} primary onDone={() => void changed()} onUnsure={() => void changed()} />
                    <div>
                      <PasskeyButton kind="create" label={t("create")} onDone={() => void changed()} onUnsure={() => void changed()} />
                      <p className="mt-2 text-[13px] text-text-secondary">{t("createHint")}</p>
                    </div>
                  </div>
                )}
                <p className="border-t border-border-faint pt-4 text-text-secondary">
                  {t("lawyerHint")}{" "}
                  <Link href="/za-yuristi" className="mc-link" onClick={close}>{t("lawyerLink")}</Link>
                </p>
              </>
            ) : (
              <>
                <div className="space-y-1">
                  {view.id ? <p>{t("you", { id: view.name ? `${view.name} (${view.id})` : view.id })}</p> : null}
                  {view.lawyer ? (
                    <p>{t("lawyer", { id: view.lawyer })}</p>
                  ) : (
                    <p className="text-text-secondary">
                      {t("notLawyer")} <Link href="/za-yuristi" className="mc-link" onClick={close}>{t("lawyerLink")}</Link>
                    </p>
                  )}
                </div>

                {view.id ? (
                  <section aria-label={t("passkeys", { count: view.passkeys.length })}>
                    <p className="text-text-secondary">{view.passkeys.length ? t("passkeys", { count: view.passkeys.length }) : t("noPasskey")}</p>
                    {confirming ? (
                      <div role="alert" className="mt-2 space-y-2">
                        <p>{t("lastPasskeyLawyer")}</p>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={busy} onClick={() => void act({ op: "drop-passkey", id: confirming, confirm: true })} className="ui-btn ui-btn--secondary">{t("passkeyRemoveConfirm")}</button>
                          <button type="button" disabled={busy} onClick={() => setConfirming(undefined)} className="ui-btn ui-btn--ghost">{t("cancel")}</button>
                        </div>
                      </div>
                    ) : null}
                    {view.passkeys.length ? (
                      <ul className="mt-2 space-y-1">
                        {view.passkeys.map((p) => (
                          <li key={p.id} className="flex items-center gap-3">
                            <span>{t("passkeyItem", { date: bgDate(p.created) })}</span>
                            <span className="font-mono text-[12px] text-text-tertiary">{p.id.slice(0, 8)}</span>
                            <button type="button" disabled={busy} onClick={() => void act({ op: "drop-passkey", id: p.id })} className="mc-link ml-auto text-[13px]">
                              {t("passkeyRemove")}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <div className="mt-3">
                      <PasskeyButton kind="add" label={t("add")} onDone={() => void changed()} onUnsure={() => void changed()} />
                    </div>
                  </section>
                ) : null}

                {view.forum ? (
                  <form
                    className="space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void act({ op: "name", name: String(new FormData(e.currentTarget).get("name") ?? "") });
                    }}
                  >
                    <label htmlFor="account-name" className="block font-medium">{t("nameTitle")}</label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input key={view.name ?? ""} id="account-name" name="name" defaultValue={view.name ?? ""} maxLength={40} className="h-9 min-w-0 flex-1 rounded-md border border-input bg-transparent px-3 text-[14px]" />
                      <button type="submit" disabled={busy} className="ui-btn ui-btn--secondary">{busy ? t("saving") : t("nameSave")}</button>
                    </div>
                    {view.name ? (
                      <button type="button" disabled={busy} onClick={() => void act({ op: "name", name: "" })} className="mc-link text-[13px]">{t("nameRemove")}</button>
                    ) : null}
                  </form>
                ) : null}

                <button type="button" disabled={busy} onClick={() => void act({ op: "sign-out" })} className="ui-btn ui-btn--secondary">
                  {busy ? t("waiting") : t("signOut")}
                </button>

                {view.id ? (
                  <details className="border-t border-border pt-4">
                    <summary className="cursor-pointer text-text-secondary">{t("deleteTitle")}</summary>
                    <form
                      className="mt-3 space-y-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void act({ op: "delete", confirm: true });
                      }}
                    >
                      <p className="text-[13px] text-text-secondary">{t("deleteLede")}</p>
                      <label className="flex items-center gap-2">
                        <input type="checkbox" name="confirm" required className="accent-[var(--ink)]" />
                        {t("deleteConfirm")}
                      </label>
                      <button type="submit" disabled={busy} className="ui-btn ui-btn--secondary">{busy ? t("deleting") : t("delete")}</button>
                    </form>
                  </details>
                ) : null}
              </>
            )}
          </div>
        </dialog>
      ) : null}
    </>
  );
}
