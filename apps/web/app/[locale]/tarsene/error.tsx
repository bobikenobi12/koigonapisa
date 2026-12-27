// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useTransition } from "react";
import { HomeSearch } from "@/components/search/home-search";
import { ErrorState } from "@/components/ui/error-state";

/** The search broke: the words stay in the field and in the address, and the button asks again. */
export default function SearchError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("nav");
  const u = useTranslations("ui.states");
  const router = useRouter();
  const q = useSearchParams().get("q")?.slice(0, 200) ?? "";
  const [busy, start] = useTransition();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="wrap pt-6">
      <h1 className="sr-only">{t("search")}</h1>
      <HomeSearch label={t("search")} placeholder={t("palette.placeholder")} submit={u("search")} initial={q} />
      <div className="mt-6">
        <ErrorState
          title={t("palette.failed")}
          busy={busy}
          onRetry={() =>
            start(() => {
              router.refresh();
              reset();
            })
          }
        >
          {error.digest ? <p className="text-small">{u("code", { code: error.digest })}</p> : null}
        </ErrorState>
      </div>
    </div>
  );
}
