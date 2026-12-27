// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { TextLink } from "@/components/ui/link";
import type { KepFile } from "@/lib/lawyer-draft";
import { FormAlert, WordButton, focusOn } from "./form-parts";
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
  const noFile = state.notice?.key === "refused" && state.notice.reason === "no-file";
  // the step replaces the form further down the page: bring it into view and say where we are
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => focusOn(title.current, "start"), []);

  return (
    <div className="grid grid-cols-1 gap-5">
      <div>
        <h3 ref={title} tabIndex={-1} className="text-item focus:outline-none">{t("title")}</h3>
        <p className="mt-1 text-ink-2">{t("lede")}</p>
        <p className="mt-2 text-small">
          <strong className="font-semibold">{t("until", { time: clock(expires) })}</strong> {t("code", { code })}
        </p>
      </div>

      {noFile ? null : <FormAlert state={passed && !state.busy && !state.notice ? { ...state, notice: { key: "kepExpired" } } : state} form={form} card={false} />}

      <ol className="grid list-decimal grid-cols-1 gap-5 pl-5">
        <li>
          <p>{t("step1")}</p>
          <div className="mt-2 flex flex-wrap gap-2.5">
            <Button icon="download" onClick={() => download("koigonapisa-vhod.pdf", "application/pdf", fromBase64(pdf))}>{t("downloadPdf")}</Button>
            <Button icon="download" onClick={() => download("koigonapisa-vhod.txt", "text/plain;charset=utf-8", statement)}>{t("downloadTxt")}</Button>
          </div>
          <p className="mt-1.5 text-small text-ink-2">{t("formats")}</p>
        </li>
        <li>
          <p>{t("step2")}</p>
          <p className="mt-1 text-small"><TextLink href="/za-yuristi#podpis" target="_blank">{t("howLink")}</TextLink></p>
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
            noValidate
          >
            <label htmlFor="kep-file">{t("step3")}</label>
            <input
              id="kep-file"
              name="file"
              type="file"
              required
              accept=".pdf,.p7s,.p7m,.txt,application/pdf,application/pkcs7-signature"
              aria-invalid={noFile || undefined}
              aria-describedby={noFile ? "kep-file-err" : undefined}
              className="mt-2 block w-full rounded-md border border-line bg-sheet p-2 text-small file:mr-3 file:min-h-10 file:cursor-pointer file:rounded-md file:border file:border-line file:bg-news file:px-3 file:font-semibold file:text-ink"
            />
            {noFile ? <div role="alert"><FieldError id="kep-file-err">{t("refused.no-file")}</FieldError></div> : null}
            <Button type="submit" variant="primary" size="lg" className="mt-3" state={state.busy ? "pending" : "idle"} stateLabel={t("checking")}>{t("submit")}</Button>
          </form>
        </li>
      </ol>
      <p className="text-small text-ink-2">{t("privacy")}</p>
      <p><WordButton disabled={state.busy} onClick={() => form.back()}>{tl("backToAnswer")}</WordButton></p>
    </div>
  );
}
