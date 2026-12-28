# 07 · Note to the international Lean and legal-tech community (English)

For the Lean Zulip (a public stream, no DMs), the Lexifina repositories (a discussion or issue
only if the repo invites it), the Lean Law Map curator (public GitHub or X only), and
legal-informatics groups. Post on or after 10.01.2027, 10:00. Update figures from
`data/export.json`.

---

**Subject:** A tax penalty whose deadline points to an article that never existed

Hello,

Art. 278d of the Bulgarian Tax and Social Insurance Procedure Code fines a platform operator up to
BGN 10,000 for missing the deadline "under Art. 143¹¹". There is no Art. 143¹¹. The deadline is in
Art. 143ya11: one letter was dropped in the official State Gazette (No. 100/2022), and the text has
read that way since 1 January 2023.
https://koigonapisa.bg/nahodka/dopk-chl-278d-al-1--r2

koigonapisa.bg finds references like this across Bulgarian law: to repealed, renumbered,
never-existing or unconstitutional provisions. It rebuilds each act day by day from the State
Gazette and shows the issue from which each reference stopped working. Data as of 28 Dec 2026:
178 such references in the 49 core acts; 670 across 395 acts, counting those built automatically.

All are at tier "Probable": machine-checked and checked against the gazette, not yet confirmed by
a lawyer.

For this community: each finding is one theorem checked by the Lean 4 kernel, and every fact
links to the gazette text it came from; Lean proves the rule, the pipeline proves the reading
(https://github.com/bobikenobi12/koigonapisa/blob/main/docs/METHODOLOGY.md). There is an MCP
server (https://koigonapisa.bg/mcp) and a REST API; findings carry Lexifina's shared kinds.

We would welcome comparisons with other jurisdictions, and corrections.

Borislav Borisov (in partnership with Alethia Labs), koigonapisa.bg
