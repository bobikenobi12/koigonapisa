// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { Label } from "@alethialabs/ui/label";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import type { KepFile } from "@/lib/lawyer-draft";
import { BUTTON, FormAlert, SECONDARY, focusOn } from "./form-parts";
import type { LawyerForm } from "./use-lawyer-form";

function download(name: string, type: string, bytes: Uint8Array | string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** „14:35“, on the reader's own clock. */
const clock = (ms: number) => new Intl.DateTimeFormat("bg-BG", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));

/** Whether a moment has passed; draws again when it does. */
function usePassed(ms: number): boolean {
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setPassed(true), Math.max(0, ms - Date.now()));
    return () => clearTimeout(id);
  }, [ms]);
  return passed;
}

/**
 * Step 2 of a КЕП sign-in: download the statement (PDF, or text for a separate .p7s), sign it
 * with the КЕП, upload the signed file. The server checks it (lib/lawyer-kep.ts) and files the
 * answer that was waiting. The step survives a reload; past its time a new file is one button away.
 */
export function KepStep({ kep, form }: { kep: KepFile; form: LawyerForm }) {
  const t = useTranslations("lawyers.kep");
  const tl = useTranslations("lawyers");
  const { state } = form;
  const { pdf, statement, code, expires } = kep;
  const passed = usePassed(expires);
  // the step replaces the form further down the page: bring it into view and say where we are
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => focusOn(title.current, "start"), []);

  return (
    <div className="mc-panel scroll-mt-20 space-y-6 p-6">
      <div>
        <h3 ref={title} tabIndex={-1} className="scroll-mt-20 text-[17px] font-medium focus:outline-none">{t("title")}</h3>
        <p className="mt-1 text-[14px] text-text-secondary">{t("lede")}</p>
        <p className="mt-1 text-[14px] font-medium">{t("until", { time: clock(expires) })}</p>
        <p className="mt-2 font-mono text-[13px]">{t("code", { code })}</p>
      </div>

      <FormAlert state={passed && !state.busy && !state.notice ? { ...state, notice: { key: "kepExpired" } } : state} form={form} card={false} />

      <ol className="list-decimal space-y-5 pl-5 text-[15px]">
        <li>
          <p>{t("step1")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={SECONDARY} onClick={() => download("koigonapisa-vhod.pdf", "application/pdf", fromBase64(pdf))}>
              {t("downloadPdf")}
            </button>
            <button type="button" className={SECONDARY} onClick={() => download("koigonapisa-vhod.txt", "text/plain;charset=utf-8", statement)}>
              {t("downloadTxt")}
            </button>
          </div>
          <p className="mt-1 text-[12.5px] text-text-tertiary">{t("formats")}</p>
        </li>
        <li>
          <p>{t("step2")}</p>
          <Link href="/za-yuristi#podpis" target="_blank" rel="noopener" className="mc-link text-[13px]">{t("howLink")}</Link>
        </li>
        <li>
          <form
            action={() => {}}
            onSubmit={(e) => {
              // sent by hand, so the chosen file stays chosen when the check fails
              e.preventDefault();
              const file = new FormData(e.currentTarget).get("file");
              form.upload(file instanceof File ? file : undefined);
            }}
            className="space-y-3"
            noValidate
          >
            <Label htmlFor="kep-file">{t("step3")}</Label>
            <input id="kep-file" name="file" type="file" required accept=".pdf,.p7s,.p7m,.txt,application/pdf,application/pkcs7-signature" className="block text-[14px]" />
            <button type="submit" disabled={state.busy} className={BUTTON}>
              {state.busy ? t("checking") : t("submit")}
            </button>
          </form>
        </li>
      </ol>
      <p className="text-[12.5px] text-text-tertiary">{t("privacy")}</p>
      <button type="button" disabled={state.busy} onClick={() => form.back()} className="mc-link text-[13px]">{tl("backToAnswer")}</button>
    </div>
  );
}
