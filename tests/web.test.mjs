// SPDX-License-Identifier: AGPL-3.0-or-later
// Модульні тести логіки налаштувань сайту (src/web/options.mjs). node --test tests/web.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { DEFAULTS, normalizeSettings, buildArgs, splitArgs, formatArgs, withPassword,
         exportSettings, importSettings } from "../src/web/options.mjs";
import { crc32, makeZip, uniqueNames } from "../src/web/zip.mjs";
import { parseArgs } from "../src/pdfcropmargins/argparse.mjs";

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

test("password goes as --password= so a leading dash is not an option", () => {
  assert.deepEqual(withPassword(["-u"], ""), ["-u"]);
  const argv = withPassword(["-u"], "-secret");
  assert.equal(parseArgs(["f.pdf", ...argv]).args.password, "-secret");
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
