<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# Gaps: what the redesign still has to bring

Generated from [`gaps.ts`](gaps.ts) by `pnpm --filter web e2e:gaps`; do not edit by hand.

Each line is a test that exists and is switched off (`test.fixme`) because the site does not do it yet.
Build it, delete its entry in `gaps.ts`, run the command above and push. The freeze needs this list empty
(docs/TESTING.md).

**6 open.**

| Page or part | Open |
| --- | --- |
| Act | 3 |
| Problem | 3 |

## Act

- [ ] `states/day-malformed.act`: a day that is not a date silently shows another day (`notice`)
- [ ] `states/day-impossible.act`: 31 February silently shows another day (`notice`)
- [ ] `nojs/act-day`: the day control needs JavaScript: no form with `den`

## Problem

- [ ] `data/problem-probable-trust`: what Lean proved and what it did not is folded away
- [ ] `data/problem-signal-trust`: what Lean proved and what it did not is folded away
- [ ] `data/problem-proven-trust`: what Lean proved and what it did not is folded away
