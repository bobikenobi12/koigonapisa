// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CheckTabs } from "@/components/check/check-tabs";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Columns, PageHead, Section, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { staticPageMeta } from "@/lib/meta";

/** Made by the products repository; Word takes the file, not its address. */
const WORD_MANIFEST = "https://word.koigonapisa.bg/manifest.xml";

/** A real run on an invented document (public/dobavki); a phone gets the part that can be read there. */
function Shot({ name, alt, size, phone }: { name: "word" | "docs"; alt: string; size: [number, number]; phone: [number, number] }) {
  return (
    <picture>
      <source media="(max-width: 47.99rem)" srcSet={`/dobavki/${name}-phone.webp`} width={phone[0]} height={phone[1]} />
      <img src={`/dobavki/${name}.webp`} alt={alt} width={size[0]} height={size[1]} loading="lazy" decoding="async" className="mt-5 h-auto max-w-full border border-line" />
    </picture>
  );
}

type Tool = "word" | "docs" | "browser";

/** Each tool's page in its store. With one, its block has the button, and Word loses the steps for adding the file by hand. */
const STORE: Partial<Record<Tool, string>> = {};

export function generateMetadata(): Metadata {
  return staticPageMeta("dobavki");
}

/**
 * The checker where a person writes: Word in the browser, Google Docs, the browser's side panel. Only what can be
 * done today has steps: a tool without a page in a store (STORE) has no button. Written for who decides for a firm.
 */
export default async function AddInsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("addins");
  const store = (k: Tool) => (STORE[k] ? <p className="mt-4"><ButtonLink href={STORE[k]} variant="primary" icon="out">{t("add")}</ButtonLink></p> : null);
  return (
    <Wrap className="pb-16">
      <PageHead title={t("title")} deck={t("lede")}>
        <CheckTabs current="/dobavki" />
      </PageHead>

      <ol className="mt-7 grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-3">
        {(["open", "connect", "check"] as const).map((k, i) => (
          <li key={k} className="border-t-2 border-ink pt-3">
            <h2 className="text-item">{i + 1}. {t(`steps.${k}.title`)}</h2>
            <p className="mt-1 text-ink-2">{t.rich(`steps.${k}.text`, { link: (c) => <TextLink href="/svurzhi">{c}</TextLink> })}</p>
          </li>
        ))}
      </ol>

      <Columns className="mt-10">
        <section id="word" aria-labelledby="word-h" className="min-w-0 scroll-mt-24">
          <h2 id="word-h" className="text-title">{t("word.title")}</h2>
          <p className="mt-2 text-ink-2">{t("word.text")}</p>
          {store("word") ?? (
            <ol className="mt-4 list-decimal space-y-2 pl-5">
              <li>{t.rich("word.save", { link: (c) => <TextLink href={WORD_MANIFEST}>{c}</TextLink> })}</li>
              {(["menu", "more", "mine", "upload"] as const).map((k) => <li key={k}>{t.rich(`word.${k}`, { b: (c) => <b>{c}</b> })}</li>)}
            </ol>
          )}
          <Shot name="word" alt={t("word.shot")} size={[1421, 742]} phone={[293, 742]} />
        </section>
        <div className="grid grid-cols-1 content-start gap-7">
          <dl className="grid grid-cols-1 gap-4">
            {(["checks", "stays", "not"] as const).map((k) => (
              <div key={k}>
                <dt className="font-semibold">{t(`firm.${k}.title`)}</dt>
                <dd className="mt-0.5 text-ink-2">{t(`firm.${k}.text`)}</dd>
              </div>
            ))}
          </dl>
          <Card>
            <h2 className="text-item">{t("example.title")}</h2>
            <p className="mt-2">{t("example.text")}</p>
            <p className="mt-4"><ButtonLink href={`/proveri?${new URLSearchParams({ q: "чл. 79б от ЗАНН", den: "2021-03-12" })}`} icon="quote">{t("example.see")}</ButtonLink></p>
          </Card>
        </div>
      </Columns>

      <Section title={t("others")}>
        <div className="mt-4 grid grid-cols-1 gap-x-10 gap-y-6 md:grid-cols-2">
          {(["docs", "browser"] as const).map((k) => (
            <section key={k} aria-labelledby={`${k}-h`}>
              <h3 id={`${k}-h`} className="text-item">{t(`${k}.title`)}</h3>
              <p className="mt-1.5 text-ink-2">{t(`${k}.text`)}</p>
              {store(k)}
              {k === "docs" ? <Shot name="docs" alt={t("docs.shot")} size={[1492, 812]} phone={[690, 600]} /> : null}
            </section>
          ))}
        </div>
      </Section>
      {STORE.docs && STORE.browser ? null : <p className="mt-8 text-small text-ink-2">{t("stores")}</p>}
    </Wrap>
  );
}
