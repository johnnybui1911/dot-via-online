import assert from "node:assert/strict";
import { test } from "node:test";
import { BEATS, QUALITY_STEPS, createProfile, easeInOut, fitBlock, formatSheetDate, ritualTargets, wrapText } from "./lacquer/helpers.js";

// Fixed-pitch stand-in for a canvas context: every character is half the font size wide.
function fakeContext() {
  return {
    font: "",
    measureText(value) {
      const size = Number(/(\d+)px/.exec(this.font)?.[1] ?? 10);
      return { width: Array.from(value).length * size * 0.5 };
    },
  };
}

test("wrapText breaks between words and keeps short text on one line", () => {
  const ctx = fakeContext();
  ctx.font = "700 20px Lora";
  assert.deepEqual(wrapText(ctx, "Khang Nguyên Store", 400), ["Khang Nguyên Store"]);
  assert.deepEqual(wrapText(ctx, "Khang Nguyên Store", 100), ["Khang", "Nguyên", "Store"]);
  assert.deepEqual(wrapText(ctx, "  ", 130), []);
});

test("wrapText breaks a word that is wider than a line", () => {
  const ctx = fakeContext();
  ctx.font = "700 20px Lora";
  const lines = wrapText(ctx, "abcdefghijklmnop", 50);
  assert.ok(lines.length > 1);
  assert.equal(lines.join(""), "abcdefghijklmnop");
  assert.ok(lines.every((line) => ctx.measureText(line).width <= 50));
});

test("fitBlock prefers one large line and falls back to more lines at smaller sizes", () => {
  const ctx = fakeContext();
  const fontFor = (size) => `700 ${size}px Lora`;
  const tiers = [[1, 100, 60], [2, 80, 40]];
  const short = fitBlock(ctx, "Store", fontFor, 400, tiers);
  assert.deepEqual(short, { lines: ["Store"], size: 100 });
  const long = fitBlock(ctx, "Khang Nguyên Store Khang", fontFor, 400, tiers);
  assert.equal(long.lines.length, 2);
  assert.ok(long.size <= 80);
});

test("fitBlock top-heavy wrapping never leaves the first line with fewer words", () => {
  const ctx = fakeContext();
  const fontFor = (size) => `700 ${size}px Lora`;
  const { lines } = fitBlock(ctx, "Khang Nguyên Store", fontFor, 360, [[3, 76, 20]], true);
  if (lines.length > 1) assert.ok(lines[0].split(" ").length >= lines[1].split(" ").length);
});

test("fitBlock cuts overflow at the smallest size", () => {
  const ctx = fakeContext();
  const result = fitBlock(ctx, "a b c d e f g h i j", (size) => `${size}px X`, 20, [[2, 40, 36]]);
  assert.equal(result.lines.length, 2);
  assert.equal(result.size, 36);
});

test("formatSheetDate uses day, month and year", () => {
  assert.equal(formatSheetDate(new Date("2026-12-21T04:00:00Z")), "Ngày 21 tháng 12 năm 2026");
  // 17:00 UTC is already the next day in Singapore.
  assert.equal(formatSheetDate(new Date("2026-12-31T17:00:00Z")), "Ngày 1 tháng 1 năm 2027");
});

test("ritualTargets is quiet before the burn and fully lit after it", () => {
  assert.deepEqual(ritualTargets("start", 0.5), { fire: 0, glow: 0, paperBurn: 0 });
  assert.deepEqual(ritualTargets("result", 0), { fire: 0.55, glow: 1, paperBurn: 1 });
});

test("ritualTargets follows the burn beats in order", () => {
  assert.equal(ritualTargets("burn", 0).fire, 0.25);
  assert.equal(ritualTargets("burn", BEATS.ignite).fire, 1);
  assert.equal(ritualTargets("burn", BEATS.paperFrom).paperBurn, 0);
  const mid = ritualTargets("burn", (BEATS.paperFrom + BEATS.paperTo) / 2);
  assert.ok(Math.abs(mid.paperBurn - 0.5) < 1e-9);
  assert.equal(ritualTargets("burn", BEATS.paperTo).paperBurn, 1);
  assert.equal(ritualTargets("burn", BEATS.glow - 0.01).glow, 0);
  assert.equal(ritualTargets("burn", BEATS.glow).glow, 1);
  // The shell runs progress up to 1.08; everything stays saturated.
  assert.deepEqual(ritualTargets("burn", 1.08), { fire: 1, glow: 1, paperBurn: 1 });
});

test("beats happen in order and inside the shell's progress range", () => {
  assert.ok(BEATS.ignite < BEATS.paperFrom && BEATS.paperFrom < BEATS.paperTo && BEATS.paperTo < BEATS.glow && BEATS.glow < 1.08);
});

test("easeInOut is clamped and symmetric", () => {
  assert.equal(easeInOut(-1), 0);
  assert.equal(easeInOut(2), 1);
  assert.ok(Math.abs(easeInOut(0.5) - 0.5) < 1e-9);
});

test("quality steps only ever take things away", () => {
  assert.equal(QUALITY_STEPS.high.reflection, true);
  assert.equal(QUALITY_STEPS.medium.reflection, false);
  assert.ok(QUALITY_STEPS.low.pixelRatio <= QUALITY_STEPS.medium.pixelRatio);
  assert.ok(createProfile(true).coins < createProfile(false).coins);
});
