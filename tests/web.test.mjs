// SPDX-License-Identifier: AGPL-3.0-or-later
// Модульні тести логіки налаштувань сайту (src/web/options.mjs). node --test tests/web.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, normalizeSettings, buildArgs, splitArgs, formatArgs, withPassword } from "../src/web/options.mjs";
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
