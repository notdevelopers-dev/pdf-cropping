// SPDX-License-Identifier: AGPL-3.0-or-later
// Модульні тести логіки налаштувань сайту (src/web/options.mjs). node --test tests/web.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { DEFAULTS, PRESETS, matchPreset, normalizeSettings, validateSettings, buildArgs, splitArgs, formatArgs,
         exportSettings, importSettings } from "../src/web/options.mjs";
import { uiCases } from "./ui_cases.mjs";
import { crc32, makeZip, uniqueNames } from "../src/web/zip.mjs";
import { parseArgs } from "../src/pdfcropmargins/argparse.mjs";
import { crop } from "../src/pdfcropmargins/core.mjs";
import * as mupdf from "mupdf";

test("defaults reproduce the old container options (liboptions.py)", () => {
  assert.deepEqual(buildArgs(DEFAULTS), ["-s", "-u", "-cs", "-p4", "30", "3", "30", "3"]);
});

test("-p4 order is left, bottom, right, top", () => {
  assert.deepEqual(buildArgs({ left: 1, top: 2, right: 3, bottom: 4, samePageSize: false, uniform: false, cropSafe: false }),
                   ["-p4", "1", "4", "3", "2"]);
});

test("settings are clamped and sanitised", () => {
  const s = normalizeSettings({ left: -5, top: 250, right: "12.345", bottom: "abc", uniform: "yes", cropSafe: false });
  assert.equal(s.left, 0); assert.equal(s.top, 100); assert.equal(s.right, 12.35); assert.equal(s.bottom, DEFAULTS.bottom);
  assert.equal(s.uniform, DEFAULTS.uniform); assert.equal(s.cropSafe, false);
});

test("generated arguments always parse", () => {
  for (const left of [0, 0.5, 30, 100]) for (const uniform of [true, false]) {
    const p = parseArgs(["f.pdf", ...buildArgs({ ...DEFAULTS, left, uniform })]);
    assert.equal(p.args.percentRetain4[0], left);
  }
});

test("splitArgs handles quotes like a shell", () => {
  assert.deepEqual(splitArgs(` -p 10  -o 'my file.pdf' -pw "a b"'c' `), ["-p", "10", "-o", "my file.pdf", "-pw", "a bc"]);
  assert.deepEqual(splitArgs(`-x ''`), ["-x", ""]);
  assert.throws(() => splitArgs(`-o 'open`), /not closed/);
});

test("formatArgs round-trips through splitArgs", () => {
  for (const argv of [["-p", "10"], ["a b", "it's", 'q"x', "", "-"], ["'", '"', "''\"\""]])
    assert.deepEqual(splitArgs(formatArgs(argv)), argv);
});

test("the password is passed beside argv and never shows up in option errors", () => {
  const doc = new mupdf.PDFDocument();
  doc.insertPage(-1, doc.addPage([0, 0, 200, 200], 0, doc.addObject({}), "0 g 50 50 100 100 re f"));
  const locked = doc.saveToBuffer("encrypt=aes-256,user-password=-secret,owner-password=o").asUint8Array().slice();
  const bad = crop(mupdf, locked, ["-p", "nope"], "f.pdf", { password: "-secret" });
  assert.equal(bad.exitCode, 2);
  assert.doesNotMatch(JSON.stringify(bad), /-secret/);
  const ok = crop(mupdf, locked, ["-u"], "f.pdf", { password: "-secret" });     // пароль з дефісом — не опція
  assert.equal(ok.exitCode, null, ok.error);
  assert.ok(ok.output.length > 0);
  assert.ok(!buildArgs(DEFAULTS).some(a => /password|^-pw$|^-x$|^-y$/.test(a)));
});

test("keeping the original file name is not an option and does not change the preset", () => {
  assert.deepEqual(buildArgs({ ...DEFAULTS, keepName: true }), buildArgs(DEFAULTS));
  assert.equal(matchPreset({ ...DEFAULTS, keepName: true }), "default");
  assert.equal(matchPreset({ ...PRESETS.book, keepName: true }), "book");
  assert.equal(importSettings(exportSettings({ ...DEFAULTS, keepName: true }, null)).settings.keepName, true);
  assert.throws(() => importSettings(JSON.stringify({ format: "pdf-cropping-settings", version: 1, settings: { keepName: "yes" } })),
                /keepName.*true or false/);
});

test("settings file round-trips, including custom options", () => {
  const s = { ...DEFAULTS, left: 12.5, uniform: false };
  assert.deepEqual(importSettings(exportSettings(s, null)), { settings: s, customCmd: null });
  assert.deepEqual(importSettings(exportSettings(DEFAULTS, "-p 0 -u")), { settings: { ...DEFAULTS }, customCmd: "-p 0 -u" });
  const data = JSON.parse(exportSettings(s, null));
  assert.equal(data.format, "pdf-cropping-settings");
  assert.equal(data.version, 1);
});

test("settings file: missing values take defaults, numbers are clamped", () => {
  const text = JSON.stringify({ format: "pdf-cropping-settings", version: 1, settings: { top: 250, cropSafe: false } });
  assert.deepEqual(importSettings(text).settings, { ...DEFAULTS, top: 100, cropSafe: false });
});

test("settings file: other files are rejected with a clear message", () => {
  const bad = (text, re) => assert.throws(() => importSettings(text), re);
  bad("not json", /doesn't contain settings/);
  bad("[]", /doesn't contain settings/);
  bad(JSON.stringify({ settings: DEFAULTS }), /doesn't contain settings/);
  bad(JSON.stringify({ format: "pdf-cropping-settings", version: 2, settings: {} }), /newer version/);
  bad(JSON.stringify({ format: "pdf-cropping-settings", version: 1, settings: { left: "10" } }), /left margin/);
  bad(JSON.stringify({ format: "pdf-cropping-settings", version: 1, settings: { uniform: 1 } }), /true or false/);
  bad(JSON.stringify({ format: "pdf-cropping-settings", version: 1, settings: {}, commandLine: 5 }), /must be text/);
});

test("crc32 matches the standard check value", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  assert.equal(crc32(new Uint8Array()), 0);
});

test("duplicate names in a ZIP get numbered", () => {
  assert.deepEqual(uniqueNames(["a.pdf", "A.pdf", "a.pdf", "b", "b"]), ["a.pdf", "A (2).pdf", "a (3).pdf", "b", "b (2)"]);
});

test("ZIP is read correctly by Python's zipfile", async (t) => {
  const py = ["python3", "python"].find(c => spawnSync(c, ["--version"]).status === 0);
  if (!py) return t.skip("Python is not installed");
  const enc = new TextEncoder();
  const files = [["report_cropped.pdf", enc.encode("%PDF-1.7 one")], ["report_cropped.pdf", new Uint8Array(70000).map((_, i) => i * 31)],
                 ["Звіт ü.txt", enc.encode("crop data")], ["empty.txt", new Uint8Array()]];
  const zip = makeZip(files.map(([name, data], i) => ({ name, data: i % 2 ? new Blob([data]) : data, size: data.length, crc: crc32(data) })),
                      new Date(2026, 11, 20, 14, 30, 58));
  const bytes = Buffer.from(await zip.arrayBuffer());
  const check = `
import io, json, sys, zipfile
z = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
assert z.testzip() is None
print(json.dumps([[i.filename, i.compress_type, list(i.date_time), z.read(i).hex()] for i in z.infolist()]))`;
  const r = spawnSync(py, ["-I", "-c", check], { input: bytes });
  assert.equal(r.status, 0, String(r.stderr));
  assert.deepEqual(JSON.parse(r.stdout), [
    ["report_cropped.pdf", 0, [2026, 12, 20, 14, 30, 58], Buffer.from(files[0][1]).toString("hex")],
    ["report_cropped (2).pdf", 0, [2026, 12, 20, 14, 30, 58], Buffer.from(files[1][1]).toString("hex")],
    ["Звіт ü.txt", 0, [2026, 12, 20, 14, 30, 58], Buffer.from(files[2][1]).toString("hex")],
    ["empty.txt", 0, [2026, 12, 20, 14, 30, 58], ""],
  ]);
});

test("every extra setting becomes the pdfCropMargins option it describes", () => {
  const p = (s) => parseArgs(["f.pdf", ...buildArgs({ ...DEFAULTS, ...s })]).args;
  assert.equal(p({ percentText: true }).percentText, true);
  assert.deepEqual(p({ offsetLeft: 1, offsetTop: 2, offsetRight: 3, offsetBottom: 4 }).absoluteOffset4, [1, 4, 3, 2]);
  assert.deepEqual(p({ preCropLeft: 5, preCropTop: 6, preCropRight: 7, preCropBottom: 8 }).absolutePreCrop4, [5, 8, 7, 6]);
  assert.equal(p({ evenOdd: true }).evenodd, true);
  assert.deepEqual(p({ ignorePages: 2 }).uniformOrderStat, [2]);
  assert.deepEqual(p({ ignorePages: 2, uniform: false }).uniformOrderStat, []);      // без -u не має сенсу (і -m вмикає -u)
  assert.equal(p({ keepHorizCenter: true }).keepHorizCenter, true);
  assert.equal(p({ keepVertCenter: true }).keepVertCenter, true);
  assert.equal(p({ centerText: "both" }).centerText, true);
  assert.equal(p({ centerText: "horizontal" }).centerTextHoriz, true);
  assert.equal(p({ centerText: "vertical" }).centerTextVert, true);
  assert.equal(p({ pages: " 1-3, 7 " }).pages, "1-3,7");
  assert.equal(p({ pageRatio: "3 : 4" }).setPageRatios, "3:4");
  assert.deepEqual(p({ threshold: -100 }).threshold, [-100]);
  // -x/-y на результат не впливають (розмір знаходиться за растром 72 dpi у будь-якому разі), тож у формі їх немає
  assert.equal(normalizeSettings({ resolution: 300 }).resolution, undefined);
  assert.equal(p({ blurs: 2 }).numBlurs, 2);
  assert.equal(p({ smooths: 3 }).numSmooths, 3);
  assert.equal(p({ saveUndo: false }).noundosave, true);
  assert.equal(p({ mode: "restore" }).restore, true);
  assert.deepEqual(buildArgs({ ...DEFAULTS, mode: "restore", evenOdd: true }), ["-r"]);
  // значення за замовчуванням нічого не додають
  assert.deepEqual(buildArgs(DEFAULTS), ["-s", "-u", "-cs", "-p4", "30", "3", "30", "3"]);
});

test("UI cases in tests/cases.json match the settings they come from", () => {
  const { cases } = JSON.parse(fs.readFileSync(new URL("./cases.json", import.meta.url), "utf8"));
  const expected = uiCases();
  for (const [k, argv] of Object.entries(expected)) assert.deepEqual(cases[k], argv, `${k}: run node tests/ui_cases.mjs --write`);
});

test("presets are recognised, and any change leaves them", () => {
  for (const name of Object.keys(PRESETS)) assert.equal(matchPreset(PRESETS[name]), name);
  assert.equal(matchPreset({ ...DEFAULTS, left: 29 }), null);
  assert.ok(buildArgs(PRESETS.book).includes("-e"));
  assert.deepEqual(buildArgs(PRESETS.ereader).slice(-2), ["-spr", "3:4"]);
});

test("page lists and page shapes are checked before cropping", () => {
  const err = (s) => validateSettings({ ...DEFAULTS, ...s });
  assert.deepEqual(err({}), {});
  assert.deepEqual(err({ pages: "1-3, 7", pageRatio: "3:4" }), {});
  assert.deepEqual(err({ pageRatio: "0.75" }), {});
  assert.ok(err({ pages: "1-3,x" }).pages);
  assert.ok(err({ pages: "-3" }).pages);
  assert.ok(err({ pageRatio: "3:0" }).pageRatio);
  assert.ok(err({ pageRatio: "abc" }).pageRatio);
  assert.ok(err({ pageRatio: "-1.5" }).pageRatio);
});

test("settings file: new settings are checked by type too", () => {
  const file = (settings) => JSON.stringify({ format: "pdf-cropping-settings", version: 1, settings });
  assert.equal(importSettings(file({ centerText: "both", pages: "2-5" })).settings.centerText, "both");
  assert.throws(() => importSettings(file({ centerText: "diagonal" })), /must be one of: off, both, horizontal, vertical/);
  assert.throws(() => importSettings(file({ pages: 5 })), /"pages".*must be text/);
  assert.throws(() => importSettings(file({ threshold: "191" })), /"threshold".*not a number/);
  // файл зі старої версії сторінки (лише поля й три прапорці) читається, решта — за замовчуванням
  const old = importSettings(file({ left: 10, top: 1, right: 10, bottom: 1, samePageSize: true, uniform: false, cropSafe: true }));
  assert.deepEqual(old.settings, { ...DEFAULTS, left: 10, top: 1, right: 10, bottom: 1, uniform: false });
});
