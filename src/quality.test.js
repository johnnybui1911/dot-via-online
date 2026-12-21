import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createQuality, TIERS, tiersFrom } from "./quality.js";

beforeEach(() => {
  globalThis.document = { hidden: false };
});

// Feeds frames of a fixed duration and returns the clock after the last one.
function run(quality, start, frameMs, seconds) {
  let now = start;
  const frames = Math.round((seconds * 1000) / frameMs);
  for (let i = 0; i < frames; i++) {
    now += frameMs;
    quality.frame(now);
  }
  return now;
}

test("applies the initial tier immediately", () => {
  const applied = [];
  const quality = createQuality("high", (tier) => applied.push(tier.name));
  assert.deepEqual(applied, ["high"]);
  assert.equal(quality.tier, "high");
});

test("unknown initial tier falls back to medium", () => {
  const quality = createQuality("ultra", () => {});
  assert.equal(quality.tier, "medium");
});

test("keeps the tier while frames are fast", () => {
  const quality = createQuality("high", () => {});
  run(quality, 1000, 1000 / 60, 10);
  assert.equal(quality.tier, "high");
  assert.ok(Math.abs(quality.fps - 60) < 1, `fps ${quality.fps}`);
});

test("steps down one tier at a time when slow and never steps back up", () => {
  const applied = [];
  const quality = createQuality("high", (tier) => applied.push(tier.name));
  let now = run(quality, 1000, 1000 / 30, 6);
  assert.equal(quality.tier, "medium");
  now = run(quality, now, 1000 / 30, 5.5);
  assert.equal(quality.tier, "low");
  run(quality, now, 1000 / 60, 10);
  assert.equal(quality.tier, "low");
  assert.deepEqual(applied, ["high", "medium", "low"]);
});

test("judges the average, so alternating fast and slow frames still step down", () => {
  const quality = createQuality("high", () => {});
  let now = 1000;
  for (let i = 0; i < 300; i++) {
    now += i % 2 ? 8 : 52; // median looks fine, average is 33 fps
    quality.frame(now);
  }
  assert.notEqual(quality.tier, "high");
});

test("a single slow window, such as a one-off hitch, does not step down", () => {
  const quality = createQuality("high", () => {});
  let now = run(quality, 1000, 1000 / 60, 3.5); // warm-up and one fast window
  now = run(quality, now, 1000 / 25, 2); // one slow window
  run(quality, now, 1000 / 60, 6);
  assert.equal(quality.tier, "high");
});

test("ignores stalls such as a backgrounded tab", () => {
  const quality = createQuality("high", () => {});
  let now = run(quality, 1000, 1000 / 60, 2);
  for (let i = 0; i < 10; i++) {
    now += 2000;
    quality.frame(now);
  }
  run(quality, now, 1000 / 60, 3);
  assert.equal(quality.tier, "high");
});

test("tiers scale every cost down from high to low", () => {
  const order = [TIERS.high, TIERS.medium, TIERS.low];
  for (let i = 1; i < order.length; i++) {
    assert.ok(order[i].pixelRatio <= order[i - 1].pixelRatio);
    assert.ok(order[i].shadowSize <= order[i - 1].shadowSize);
    assert.ok(order[i].density < order[i - 1].density);
    assert.ok(order[i].fireShadowSize <= order[i - 1].fireShadowSize);
    assert.ok(order[i].reflection <= order[i - 1].reflection);
    assert.ok(order[i].fireSteps < order[i - 1].fireSteps);
  }
  assert.equal(TIERS.low.bloom, false);
  assert.equal(TIERS.low.shadowSize, 0);
  assert.equal(TIERS.low.film, false);
  // Only the high tier pays for the moving fire shadow and the mirrored floor render.
  assert.equal(TIERS.medium.fireShadowSize, 0);
  assert.equal(TIERS.medium.reflection, 0);
});

test("lists every tier the stepper can reach in the order it steps", () => {
  assert.deepEqual(tiersFrom("high"), ["high", "medium", "low"]);
  assert.deepEqual(tiersFrom("medium"), ["medium", "low"]);
  assert.deepEqual(tiersFrom("low"), ["low"]);
  assert.deepEqual(tiersFrom("ultra"), ["medium", "low"]);
});

test("a device stuck at a few frames per second still steps down", () => {
  const quality = createQuality("high", () => {});
  run(quality, 1000, 333, 40);
  assert.notEqual(quality.tier, "high");
});

test("two short hitches in a row do not cost a tier on a fast device", () => {
  const quality = createQuality("high", () => {});
  let now = run(quality, 1000, 1000 / 60, 4);
  for (let i = 0; i < 2; i++) {
    now += 800;
    quality.frame(now);
    now = run(quality, now, 1000 / 60, 1.7);
  }
  run(quality, now, 1000 / 60, 6);
  assert.equal(quality.tier, "high");
});
