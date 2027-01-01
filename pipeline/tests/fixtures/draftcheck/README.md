# Sections of bills the draft check could not carry out

Lines as `murtvi.parse.rtf.rtf_text` gives them from the bill's RTF on parliament.bg, cut from
the § to the next §, nothing edited. Found by the draft-check harness (docs/DRAFT-CHECK.md).

- `bill-354-01-78-par-26.txt` — bill 354-01-78 (parliament id 14670), § 26, on the ЗКПО. Point
  10 („В чл. 242 се правят следните изменения и допълнения:“) numbers its own parts „1.“ and
  „2.“, not „а)“ and „б)“, and its part 1 reads „Досегашният текста става ал. 1 и в нея думите
  … се заличават“. Result: `target al-1 does not exist` for the deletion and ` does not exist`
  for the renumbering (no article). The law as adopted (ДВ, idMat of the recipe entry for
  14670) has the same change under letters, and the rebuild applies it.
- `bill-802-01-40-par-14.txt` — bill 802-01-40 (parliament id 78238), § 14, on the КЗ. In т. 3
  („В ал. 4 изречение първо се изменя така:“) the new sentence stands on two lines: the RTF has
  a paragraph break before „чл. 110“. Result: `the new sentence spans several lines (with
  sub-units)`. ДВ prints the sentence on one line.
- `kz-chl-149-al-4-on-2018-12-06.txt` — чл. 149, ал. 4 of the КЗ as the export has it the day
  before that law's main day (7.12.2018).
