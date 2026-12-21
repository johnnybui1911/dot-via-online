import assert from "node:assert/strict";
import { test } from "node:test";
import { fireFlicker } from "./fire.js";

test("flicker stays in a sensible band and never goes dark", () => {
  let lo = Infinity;
  let hi = -Infinity;
  for (let t = 0; t < 120; t += 0.01) {
    const k = fireFlicker(t);
    lo = Math.min(lo, k.intensity);
    hi = Math.max(hi, k.intensity);
    for (const v of [k.intensity, k.dx, k.dy, k.dz]) assert.ok(Number.isFinite(v));
    assert.ok(Math.abs(k.dx) < 0.1 && Math.abs(k.dz) < 0.1 && Math.abs(k.dy) < 0.1);
  }
  assert.ok(lo > 0.4, `dimmest ${lo}`);
  assert.ok(hi < 1.4, `brightest ${hi}`);
  assert.ok(hi - lo > 0.15, "the flame must visibly breathe");
});

test("flicker is deterministic and irregular", () => {
  assert.deepEqual(fireFlicker(3.7), fireFlicker(3.7));
  const a = fireFlicker(1.0).intensity;
  const b = fireFlicker(1.0 + 2 * Math.PI / 1.7).intensity; // one period of the slowest sine
  assert.notEqual(a, b);
});
