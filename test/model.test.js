// The port in src/model.js must score every county/day/species exactly like the prototype.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import MODEL from "../src/model.js";

const html = fs.readFileSync(new URL("../current-version/index.html", import.meta.url), "utf8");
const src = html.slice(html.indexOf("const MODEL={"), html.indexOf("if(typeof module"));
const PROTO = vm.runInNewContext(src + ";MODEL");
const W = JSON.parse(fs.readFileSync(new URL("../current-version/wx2026.json", import.meta.url)));

test("model.js matches the prototype on wx2026.json", () => {
  let n = 0;
  for (const sp of ["kantarell", "karljohan", "tratt", "trumpet"])
    for (const c of Object.keys(W.rain))
      for (let i = 0; i < W.rain[c].length; i++) {
        const d = new Date(W.start + "T12:00:00"); d.setDate(d.getDate() + i);
        assert.equal(MODEL.score(sp, W.rain[c], W.temp[c], i, d), PROTO.score(sp, W.rain[c], W.temp[c], i, d));
        n++;
      }
  for (let g = 0; g < 900; g += 7) assert.equal(MODEL.ripe(g), PROTO.ripe(g));
  assert.ok(n > 8000);
});
