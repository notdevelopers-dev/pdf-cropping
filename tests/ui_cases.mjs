// SPDX-License-Identifier: AGPL-3.0-or-later
// Налаштування сайту, чиї аргументи входять у наскрізні тести (tests/cases.json, ключі ui_*):
// так кожна опція інтерфейсу порівнюється з оригінальним pdfCropMargins.
// Після зміни запустіть `node tests/ui_cases.mjs --write`; tests/web.test.mjs перевіряє, що вони збігаються.
import fs from "node:fs";
import { DEFAULTS, PRESETS, buildArgs } from "../src/web/options.mjs";

export const UI_SETTINGS = {
  ui_default: DEFAULTS,
  ui_tight: PRESETS.tight,
  ui_book: PRESETS.book,
  ui_ereader: PRESETS.ereader,
  ui_all: {
    ...DEFAULTS, left: 12.5, top: 4, right: 20, bottom: 0,
    offsetLeft: 2, offsetTop: -3, offsetRight: 4, offsetBottom: 0,
    preCropLeft: 5, preCropTop: 5, preCropRight: 5, preCropBottom: 5,
    evenOdd: true, ignorePages: 1, keepHorizCenter: true, centerText: "both",
    pages: "1-3, 5", pageRatio: "3:4", threshold: 170, resolution: 150, blurs: 1, smooths: 1, saveUndo: false,
  },
  ui_content: {
    ...DEFAULTS, percentText: true, left: 5, top: 5, right: 5, bottom: 5, uniform: false, samePageSize: false,
    keepVertCenter: true, centerText: "vertical", pages: "2-4", resolution: 300,
  },
  ui_dark: { ...DEFAULTS, cropSafe: false, threshold: -100, smooths: 2, offsetLeft: -10, offsetRight: -10, centerText: "horizontal" },
  ui_restore: { ...DEFAULTS, mode: "restore" },
};

export const uiCases = () => Object.fromEntries(Object.entries(UI_SETTINGS).map(([k, s]) => [k, buildArgs(s)]));

if (process.argv[2] === "--write") {
  const file = new URL("./cases.json", import.meta.url);
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const k of Object.keys(data.cases)) if (k.startsWith("ui_")) delete data.cases[k];
  Object.assign(data.cases, uiCases());
  fs.writeFileSync(file, JSON.stringify(data, null, 1) + "\n");
  console.log(uiCases());
}
