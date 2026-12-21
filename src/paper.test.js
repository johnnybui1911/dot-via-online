import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { fitLines, uprightPaperGeometry } from "./paper.js";

const W = 0.95;
const H = 1.48;

// Upright and facing +Z: z is flat, u grows with x, v grows with y.
function assertUpright(geometry) {
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.x - W) < 1e-5 && Math.abs(size.y - H) < 1e-5, `size ${size.x} x ${size.y}`);
  for (let i = 0; i < pos.count; i++) {
    assert.ok(Math.abs(pos.getZ(i)) < 1e-6, "plane is not flat in XY");
    if (Math.abs(pos.getX(i)) > 1e-6) assert.equal(pos.getX(i) > 0, uv.getX(i) > 0.5, "u runs the wrong way");
    if (Math.abs(pos.getY(i)) > 1e-6) assert.equal(pos.getY(i) > 0, uv.getY(i) > 0.5, "v runs the wrong way");
  }
}

const cases = {
  "already upright": (g) => g,
  "lying flat face up (Blender default plane)": (g) => g.rotateX(-Math.PI / 2),
  "lying flat face down": (g) => g.rotateX(Math.PI / 2),
  "lying flat and turned 90 degrees": (g) => g.rotateX(-Math.PI / 2).rotateY(Math.PI / 2),
  "upright but mirrored": (g) => g.rotateY(Math.PI),
  "upright but upside down": (g) => g.rotateZ(Math.PI),
  "upright but on its side": (g) => g.rotateZ(Math.PI / 2),
  "standing in the YZ plane": (g) => g.rotateY(Math.PI / 2),
  "offset from the origin": (g) => g.translate(3, 1, -2),
};

for (const [name, author] of Object.entries(cases)) {
  test(`stands the paper upright when ${name}`, () => {
    assertUpright(uprightPaperGeometry(author(new THREE.PlaneGeometry(W, H, 3, 5))));
  });
}

// Every character is half the font size wide, which is enough to exercise the fitting rules.
function fakeContext() {
  return {
    font: "",
    measureText(text) {
      const size = Number(/(\d+)px/.exec(this.font)[1]);
      return { width: Array.from(text).length * size * 0.5 };
    },
  };
}

const FIT = { maxWidth: 200, maxLines: 2, start: 40, min: 20, family: "x", weight: 600 };

test("fitLines keeps short text on one line at the starting size", () => {
  assert.deepEqual(fitLines(fakeContext(), "Ế quá", FIT), { size: 40, lines: ["Ế quá"] });
});

test("fitLines prefers wrapping at the starting size to shrinking", () => {
  assert.deepEqual(fitLines(fakeContext(), "Hôm nay ế khách", FIT), { size: 40, lines: ["Hôm nay ế", "khách"] });
});

test("fitLines wraps at spaces before shrinking below what two lines allow", () => {
  const text = "Khách hỏi giá rồi im lặng cả ngày";
  const result = fitLines(fakeContext(), text, FIT);
  assert.equal(result.lines.length, 2);
  assert.equal(result.lines.join(" "), text);
  const ctx = fakeContext();
  ctx.font = `600 ${result.size}px x`;
  result.lines.forEach((line) => assert.ok(ctx.measureText(line).width <= FIT.maxWidth));
});

test("fitLines never leaves the first line with fewer words than the second", () => {
  // "Khang" / "Nguyên Store" would fit at size 40 only if the first line could be the short one.
  const result = fitLines(fakeContext(), "Khang Nguyên Store", { ...FIT, maxWidth: 260 });
  assert.deepEqual(result.lines, ["Khang Nguyên", "Store"]);
  for (const text of ["Khang Nguyên Store", "Cửa hàng hoa Nắng Mai", "An Nhiên Shop Online"]) {
    const { lines } = fitLines(fakeContext(), text, FIT);
    if (lines.length === 2) assert.ok(lines[0].split(" ").length >= lines[1].split(" ").length, lines.join(" | "));
  }
});

test("fitLines breaks a single word that is wider than a line", () => {
  const result = fitLines(fakeContext(), "x".repeat(30), FIT);
  assert.equal(result.lines.join(""), "x".repeat(30));
  assert.ok(result.lines.length <= 2);
});

test("fitLines cuts overflow at the minimum size with an ellipsis", () => {
  const result = fitLines(fakeContext(), "x".repeat(100), FIT);
  assert.equal(result.size, FIT.min);
  assert.equal(result.lines.length, 2);
  assert.ok(result.lines[1].endsWith("…"));
  assert.ok(Array.from(result.lines[1]).length * FIT.min * 0.5 <= FIT.maxWidth);
});

test("rejects a plane without UVs", () => {
  const geometry = new THREE.PlaneGeometry(W, H);
  geometry.deleteAttribute("uv");
  assert.throws(() => uprightPaperGeometry(geometry), /no UVs/);
});
