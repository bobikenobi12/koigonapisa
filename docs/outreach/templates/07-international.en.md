# 07 · Note to the international Lean and legal-tech community (English)

For the Lean Zulip (a public stream, no DMs), the Lexifina repositories (a discussion or issue
only if the repo invites it), the Lean Law Map curator (public GitHub or X only), and
legal-informatics groups. Post on or after 24.01.2027, 10:00. Update figures from
`data/export.json`.

---

**Subject:** Bulgaria's traffic law cites a paragraph struck down six years earlier

Hello,

Art. 189e(13) of the Bulgarian Road Traffic Act, passed in 2018, applies Art. 189(13) to penalties for
unpaid road tolls. The Constitutional Court had struck Art. 189(13) down in 2012 (State Gazette No. 20/2012).
https://koigonapisa.bg/nahodka/zdvp-chl-189e-al-13--r4

koigonapisa.bg finds references like this in Bulgarian law: to repealed, renumbered, never-existing
or unconstitutional provisions. It rebuilds each act day by day from the State Gazette. Data as of
28 Dec 2026: 178 in the 49 core acts; 670 across 395 acts, counting those built automatically.

All are at tier "Probable": machine-checked, nearly all compared with the gazette by AI, none
confirmed by a lawyer yet.

Each problem is one theorem checked by the Lean 4 kernel. Lean proves the rule, not that our pipeline
read the gazette correctly: https://github.com/bobikenobi12/koigonapisa/blob/main/docs/METHODOLOGY.md.
There is an MCP server (https://koigonapisa.bg/mcp) and a REST API.

Is anyone doing the same for another jurisdiction? I would like to compare.

Borislav Borisov, https://koigonapisa.bg
inquiry@koigonapisa.bg
