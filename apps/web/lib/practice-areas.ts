// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The areas of practice a lawyer may choose problems from (/za-yuristi?oblast=…). An act is in one
 * area, by its title: the first rule that matches, so that a new act needs no list to be kept.
 * Only an order of work: nothing about a problem depends on it.
 */
export const AREAS = ["grazhdansko", "targovsko", "danatsi", "trud", "nakazatelno", "imoti", "zdrave", "okolna-sreda", "transport", "obrazovanie", "administrativno"] as const;
export type Area = (typeof AREAS)[number];

/** Acts whose title says another area than their practice. */
const BY_SLUG: Record<string, Area> = {
  dopk: "danatsi",
  zuzso: "imoti",
  znso: "nakazatelno",
  zzdpdpordmu: "obrazovanie",
  zarpodm: "obrazovanie",
  zgvrsnr: "trud",
  zmdvipornsmgpp: "zdrave",
  zoz: "targovsko",
  zann: "administrativno",
};

const RULES: [Area, RegExp][] = [
  ["nakazatelno", /наказател[не]|екстрадиц|заповед|трафика|противообществен|корупция|наказания|изпирането|незаконно придобит|специалните разузнавателни|тероризм|национална сигурност|разузнаван|отбран|въоръжен|военн|оръжи|боеприпас|вътрешните работи|полиция|класифицирана|(?<!агр)охран|обществения ред|ядрен/],
  ["danatsi", /данъ|данък|облагане|акциз|митни|приходите|хазарт|счетовод|финансов одит/],
  ["trud", /труд|социалн|заетост|работни|служител|семейни помощи|увреждания|личната помощ|пенсион/],
  ["zdrave", /здрав|трансплантац|кръв|червен кръст|фармацевт|лекарств|лечебни|медицин|наркотичн|тютюн/],
  ["okolna-sreda", /околна|отпадъ|климат|водите|биологичн|енерг|нефт|растения|растителн|лова|рибарств|животн|ветеринар|фураж|земеделск|посевн|генетично|подземни| гори|почвите|въздух|защитените територии|пчелар|маслодайн|храни|вино|напояване|водоснабд|аренда|въглероден/],
  ["imoti", /устройство|собственост|собствеността|одържавени|държавната собственост|общинската собственост|жилищн|кадастър|черноморск|концесии|наследство$|туризм/],
  ["transport", /движението|пътищ|железопът|въздухоплав|морск|пристанищ|пощенск|електронните съобщения|превоз|обществения транспорт|съобщителни мрежи/],
  ["obrazovanie", /образование|академичн|научни|студенти|културн|култура|авторск|радиото|филмов|спорта|архивен|вероизповед|паметниц|марки|дизайн/],
  ["targovsko", /търговск|банк|кредит|несъстоятелн|застрахов|финансови|финансов|ценни книжа|инвестици|платежн|потребител|конкуренц|приватизац|дружества|стопанск|булстат|еврото|валутн|продуктите|занаят|залози|криптоактив|стоков|облигации|арбитраж|електронната търговия|кооперац|патент/],
  ["grazhdansko", /граждански процес|нотариус|съдебни изпълнители|медиация|отговорността на държавата|семеен|задължения|наследството|лицата и семейството|международното частно|домашното насилие|закрила на детето|нестопанска цел|дискриминация|етажн/],
];

export function areaOf(act: { slug: string; title: string }): Area {
  const title = act.title.toLocaleLowerCase("bg");
  return BY_SLUG[act.slug] ?? RULES.find(([, re]) => re.test(title))?.[0] ?? "administrativno";
}
