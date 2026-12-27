<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# Gaps: what the redesign still has to bring

Generated from [`gaps.ts`](gaps.ts) by `pnpm --filter web e2e:gaps`; do not edit by hand.

Each line is a test that exists and is switched off (`test.fixme`) because the site does not do it yet.
Build it, delete its entry in `gaps.ts`, run the command above and push. The freeze needs this list empty
(docs/TESTING.md).

**4 open.**

| Page or part | Open |
| --- | --- |
| Every page | 1 |
| Problem | 3 |

## Every page

- [ ] `states/navigation.slow`: a link to a slow page shows nothing until it is there

## Problem

- [ ] `data/problem-probable-trust`: what Lean proved and what it did not is folded away
- [ ] `data/problem-signal-trust`: what Lean proved and what it did not is folded away
- [ ] `data/problem-proven-trust`: what Lean proved and what it did not is folded away
