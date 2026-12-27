// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { TextLink } from "@/components/ui/link";

/**
 * A page that broke while it was drawn. The bar and the foot stay, the address stays (so the day,
 * the filters and the page number do too), and the button draws the same page again.
 */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("ui.states");
  const router = useRouter();
  const [busy, start] = useTransition();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="wrap pt-10 lg:pt-16" data-testid="error-state" role="alert">
      <Icon name="warn" className="mb-4 !size-10 text-red" />
      <h1 className="max-w-[16em] text-display">{t("page")}</h1>
      <p className="mt-2.5 max-w-[40em] text-deck text-ink-2">{t("pageText")}</p>
      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button
          variant="primary"
          icon="refresh"
          data-testid="retry"
          state={busy ? "pending" : "idle"}
          onClick={() =>
            start(() => {
              router.refresh();
              reset();
            })
          }
        >
          {t("retry")}
        </Button>
        <TextLink look="action" href="/">{t("home")}</TextLink>
      </div>
      {error.digest ? <p className="mt-8 text-small text-ink-3">{t("code", { code: error.digest })}</p> : null}
    </div>
  );
}
