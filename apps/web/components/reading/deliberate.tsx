// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Deliberate, DeliberateRule } from "@murtvi/schema";
import { CiteText } from "@/components/ui/cite";
import { Rows } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { Disclosure } from "@/components/ui/navigation";
import { DELIBERATE_RULE } from "@/lib/buckets";
import { num } from "@/lib/ui/num";

interface ActRef {
  short: string;
  title: string;
}

/** References to repealed text that the legislator meant, by the reason they were kept, the commonest first. */
export function DeliberateList({ items, act }: { items: Deliberate[]; act: (slug: string) => ActRef | undefined }) {
  const by = new Map<DeliberateRule, Deliberate[]>();
  for (const d of items) by.set(d.rule, [...(by.get(d.rule) ?? []), d]);
  const cite = (u: Deliberate["src"]) => {
    const a = act(u.act);
    const text = <CiteText label={u.label} act={a} />;
    return a && u.slug ? <TextLink href={`/akt/${u.act}/${u.slug}`}>{text}</TextLink> : text;
  };
  return (
    <div>
      {[...by.entries()]
        .sort((a, b) => b[1].length - a[1].length)
        .map(([rule, list]) => (
          <Disclosure key={rule} row summary={upper(DELIBERATE_RULE[rule].bg)} note={num(list.length)}>
            <Rows tight>
              {list.map((d) => (
                <li key={d.reference}>
                  <p>{cite(d.src)} <span aria-hidden="true">→</span> {cite(d.tgt)}</p>
                  <p className="mt-0.5 max-w-[46em] text-small text-ink-2">{d.reason.bg}</p>
                </li>
              ))}
            </Rows>
          </Disclosure>
        ))}
    </div>
  );
}

const upper = (s: string) => s.replace(/^(„?)(\p{Ll})/u, (_, q: string, c: string) => q + c.toLocaleUpperCase("bg"));
