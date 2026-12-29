// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { JsonLd } from "@/components/json-ld";
import { OpenOnHash } from "@/components/open-on-hash";
import { Copyable } from "@/components/reading/api-example";
import { Numbers } from "@/components/reading/numbers";
import { Card } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Columns, PageHead, Rows, Section, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { Code } from "@/components/ui/navigation";
import { Table } from "@/components/ui/table";
import { COMMITTEES, actsOfCommittee } from "@/lib/committees";
import { curatedFindings, getDataset, getIndex } from "@/lib/data";
import { SITE_URL, exampleHref, formatDate, formatDv } from "@/lib/format";
import { datasetLd } from "@/lib/jsonld";
import { checkCitation } from "@/lib/legal/check";
import { staticPageMeta } from "@/lib/meta";
import { exampleOf } from "@/lib/method";
import { plainFinding } from "@/lib/plain";
import { LIMITS, inForce } from "@/lib/rate-limit";
import { CC0_EXPORT, CC0_RELEASE, CC0_UNTIL } from "@/lib/terms";
import { num } from "@/lib/ui/num";

export function generateMetadata(): Metadata {
  return staticPageMeta("danni");
}

/** The limits a reader of the data can meet; the forms' own are not theirs to know. */
const PUBLIC_LIMITS = ["check", "checkDecree", "search", "list", "finding", "mcp", "index", "actFile", "graph"] as const;

export default async function DataPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("pages.data");
  const ta = await getTranslations("pages.ai");
  const tn = await getTranslations("pages.numbers");
  const tt = await getTranslations("tier");
  const index = getIndex();
  const asOf = formatDate(index.asOf, "bg");
  const act = index.acts[0]?.slug ?? "zzd";
  const f = exampleOf(curatedFindings());
  const committee = Object.entries(COMMITTEES.committees).find(([id, c]) => c.current && actsOfCommittee(id).size > 0)?.[0] ?? "{id}";

  // the command and its real answer, on the day of the data so that both stay true
  const asked = f?.tgt.label ?? "чл. 45 от ЗЗД";
  const curl = `curl -G ${SITE_URL}/api/v1/check \\\n  --data-urlencode "q=${asked}" \\\n  --data-urlencode "den=${index.asOf}"`;
  const r = checkCitation(getDataset(), asked, index.asOf, index.asOf);
  const answer = r.type === "verdict"
    ? JSON.stringify({ result: { label: r.label, date: r.date, verdict: r.verdict, tier: r.tier, ...(r.source?.dv ? { source: { dv: { year: r.source.dv.year, number: r.source.dv.number, date: r.source.dv.date } } } : {}), href: r.href } }, null, 2)
    : null;

  const endpoints: [string, string, string][] = [
    ["GET", `/api/v1/check?q=${asked}`, t("ep.check")],
    ["POST", "/api/v1/check-decree", t("ep.decree")],
    ["GET", "/api/v1/search?q=срок за обжалване", t("ep.search")],
    ["GET", "/api/v1/acts?problemi=veroyatno&tip=kodeks,zakon", t("ep.acts")],
    ["GET", `/api/v1/acts/${act}.json`, t("ep.act")],
    ["GET", "/api/v1/findings?problemi=veroyatno&ot=2015", t("ep.findings")],
    ["GET", f ? `/api/v1/findings/${f.id}.json` : "/api/v1/findings/{id}.json", t("ep.finding")],
    ["GET", `/api/v1/digest?committee=${committee}`, t("ep.digest")],
  ];
  const address = (method: string, path: string) =>
    method === "GET" && !path.includes("{") ? <TextLink mono href={exampleHref(path)}>{path}</TextLink> : <span className="font-mono text-code [overflow-wrap:anywhere]">{path}</span>;

  const cite = f
    ? t("citeLine", {
        claim: `${plainFinding(f, "bg").what}${f.brokenSince?.cause?.dv ? ` ${formatDv(f.brokenSince.cause.dv, "bg").replace(/\.$/, "")}.` : ""}`,
        tier: tt(f.tier),
        url: `${SITE_URL}/nahodka/${f.id}`,
        date: asOf,
      })
    : null;

  return (
    <Wrap className="pb-16">
      <JsonLd data={datasetLd(index)} />
      <OpenOnHash />
      <PageHead title={t("title")} deck={t("deck")} />

      <Section id="opitayte" title={t("try")} className="!mt-8">
        <p className="mb-3 text-ink-2">{t("tryText")}</p>
        <Columns split="half">
          <div>
            <h3 className="mb-2 text-item">{t("command")}</h3>
            <Copyable label={t("command")} copy={t("copyCommand")}>{curl}</Copyable>
          </div>
          {answer ? (
            <div>
              <h3 className="mb-2 text-item">{t("answer")}</h3>
              <Code label={t("answer")}>{answer}</Code>
              <p className="mt-2.5 text-small text-ink-2">{t("answerNote")}</p>
            </div>
          ) : null}
        </Columns>
      </Section>

      <Section id="izteglyane" title={t("files")}>
        <Table
          caption={t("files")}
          columns={[{ key: "file", label: t("file") }, { key: "what", label: t("what") }, { key: "size", label: t("size"), num: true }]}
          rows={[
            { key: "all", cells: [<TextLink key="a" href={CC0_EXPORT.url}>{t("all", { date: formatDate(CC0_EXPORT.asOf, "bg") })}</TextLink>, t("allText"), t("mb", { size: num(Math.round(CC0_EXPORT.bytes / 1e6)) })] },
            { key: "releases", cells: [<TextLink key="a" href={CC0_RELEASE.url}>{t("releases", { date: formatDate(CC0_RELEASE.asOf, "bg") })}</TextLink>, t("releasesText"), ""] },
            { key: "index", cells: [<TextLink key="a" href="/api/v1/index.json">index.json</TextLink>, t("index"), ""] },
            { key: "schema", cells: [<TextLink key="a" href="/api/v1/schema.json">schema.json</TextLink>, t("schema"), ""] },
          ]}
        />
        <p className="mt-3 max-w-[46em] text-ink-2">{t.rich("filesNote", { date: formatDate(CC0_UNTIL, "bg"), terms: (c) => <TextLink href="/usloviya">{c}</TextLink> })}</p>
      </Section>

      <Section id="api" title={t("api")} action={<TextLink href="/api/openapi.json">{t("openapi")}</TextLink>}>
        <p className="mb-3 max-w-[46em] text-ink-2">{t("apiText")}</p>
        <Table
          caption={t("endpoints")}
          columns={[{ key: "what", label: t("what") }, { key: "address", label: t("address") }]}
          rows={endpoints.map(([method, path, what]) => ({
            key: path,
            cells: [what, <span key="p"><span className="mr-2 text-small text-ink-3">{method}</span>{address(method, path)}</span>],
          }))}
        />
        <h3 id="limiti" className="mt-8 text-item">{t("limits")}</h3>
        <p className="mt-1.5 mb-2 max-w-[46em] text-ink-2">{t.rich("limitsText", { mail: (c) => <TextLink href="mailto:inquiry@koigonapisa.bg">{c}</TextLink> })}</p>
        <Table
          testId="limits"
          caption={t("limits")}
          columns={[{ key: "service", label: t("service") }, { key: "n", label: t("perMinute"), num: true }, { key: "d", label: t("perDay"), num: true }]}
          rows={PUBLIC_LIMITS.map((k) => {
            const l = inForce(LIMITS[k]);
            return { key: k, cells: [t(`limit.${k}`), num(l.perMinute), l.perDay ? num(l.perDay) : "–"] };
          })}
        />
      </Section>

      <Section id="mcp" title={ta("mcp")}>
        <p className="mb-3 max-w-[46em] text-ink-2">{ta("mcpText")}</p>
        <Columns split="half">
          <div>
            <h3 className="mb-2 text-item">{ta("mcpClaude")}</h3>
            <Copyable label={ta("mcpClaude")} copy={t("copyCommand")}>{`claude mcp add --transport http koigonapisa ${SITE_URL}/mcp`}</Copyable>
          </div>
          <div>
            <h3 className="mb-2 text-item">{ta("mcpConfig")}</h3>
            <Copyable label={ta("mcpConfig")} copy={t("copyAddress")}>{`${SITE_URL}/mcp`}</Copyable>
          </div>
        </Columns>
        <p className="mt-5 max-w-[46em]"><b>{ta("mcpAsk")}</b> „{ta("mcpQuestion")}“</p>
      </Section>

      <Section id="ai" title={ta("title")}>
        <Rows tight>
          <li>
            <p className="font-semibold">{ta("md")}</p>
            <p className="text-ink-2">{ta("mdText")} <TextLink href={`/akt/${act}.md`}>/akt/{act}.md</TextLink></p>
          </li>
          <li><p><TextLink href="/llms.txt">llms.txt</TextLink> <span className="text-ink-2">{ta("llms")}</span></p></li>
          <li><p><TextLink href="/llms-full.txt">llms-full.txt</TextLink> <span className="text-ink-2">{ta("llmsFull")}</span></p></li>
          <li className="text-ink-2">{ta("jsonld")}</li>
        </Rows>
      </Section>

      {cite ? (
        <Section id="tsitirane" title={t("cite")}>
          <p className="mb-3 max-w-[46em] text-ink-2">{t("citeText")}</p>
          <Card className="max-w-[46em]"><p className="[overflow-wrap:anywhere]">{cite}</p></Card>
          <div className="mt-2.5"><CopyButton text={cite} size="sm">{t("copyText")}</CopyButton></div>
        </Section>
      ) : null}

      <Section id="broene" title={tn("title")}>
        <p className="mb-2 max-w-[46em] text-ink-2">{tn("text")}</p>
        <Numbers index={index} />
      </Section>
    </Wrap>
  );
}
