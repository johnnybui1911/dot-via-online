import assert from "node:assert/strict";
import test from "node:test";
import { burnStages, fitBlock, fovFor, widePose, wrapText } from "./gentle/logic.js";

const measureAt = (size, text) => Array.from(text).length * size * 0.5;

test("wrapText keeps lines within the width and breaks words that cannot fit", () => {
  const measure = (text) => Array.from(text).length * 10;
  assert.deepEqual(wrapText(measure, "Khang Nguyên Store", 100), ["Khang", "Nguyên", "Store"]);
  assert.deepEqual(wrapText(measure, "ab cd", 100), ["ab cd"]);
  assert.deepEqual(wrapText(measure, "abcdefghijklmno", 100), ["abcdefghij", "klmno"]);
  assert.deepEqual(wrapText(measure, "   ", 100), []);
});

test("fitBlock prefers one large line, then more lines at smaller sizes", () => {
  const one = fitBlock(measureAt, "Store", 400, [[1, 100, 40]]);
  assert.deepEqual(one, { lines: ["Store"], size: 100 });
  const tiers = [[1, 150, 108], [2, 136, 72], [3, 84, 50]];
  const two = fitBlock(measureAt, "Khang Nguyên Store", 400, tiers);
  assert.ok(two.lines.length >= 2);
  assert.ok(two.lines.every((line) => measureAt(two.size, line) <= 400));
});

test("fitBlock topHeavy never leaves the first line with fewer words than the second", () => {
  const tiers = [[3, 84, 50]];
  const plain = fitBlock(measureAt, "Khang Nguyên Store Online Shop", 300, tiers);
  const heavy = fitBlock(measureAt, "Khang Nguyên Store Online Shop", 300, tiers, { topHeavy: true });
  const words = (line) => line.split(" ").length;
  assert.ok(plain.size >= heavy.size);
  if (heavy.lines.length > 1 && heavy.size > 50) assert.ok(words(heavy.lines[0]) >= words(heavy.lines[1]));
});

test("fitBlock cuts overflow at the smallest size", () => {
  const cut = fitBlock(measureAt, "một hai ba bốn năm sáu bảy tám chín mười", 120, [[1, 40, 20]]);
  assert.equal(cut.lines.length, 1);
  assert.equal(cut.size, 20);
});

test("burnStages: smoulders, ignites, then burns the sheet fully by the end of the burn", () => {
  assert.equal(burnStages(0).fire, 0.25);
  assert.equal(burnStages(0).paper, 0);
  assert.equal(burnStages(0.2).fire, 1);
  assert.ok(burnStages(0.5).paper > 0.3 && burnStages(0.5).paper < 0.6);
  assert.equal(burnStages(1).paper, 1);
  assert.equal(burnStages(1.08).paper, 1);
  assert.equal(burnStages(-1).paper, 0);
  let last = 0;
  for (let p = 0; p <= 1.08; p += 0.01) {
    const { paper } = burnStages(p);
    assert.ok(paper >= last);
    last = paper;
  }
});

test("widePose backs off on narrow screens and stays fixed on landscape", () => {
  const phone = widePose(390 / 844);
  const wide = widePose(16 / 9);
  assert.ok(phone.position[2] > wide.position[2]);
  assert.ok(phone.position[2] <= 19);
  assert.deepEqual(widePose(2), widePose(1.2));
  assert.equal(fovFor(0.5), 60);
  assert.equal(fovFor(1.6), 46);
  assert.ok(widePose(0.2).position[2] <= 19);
});
