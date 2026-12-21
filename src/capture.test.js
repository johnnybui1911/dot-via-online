import assert from "node:assert/strict";
import { test } from "node:test";
import { fitName, NAME_ONE_LINE_MAX } from "./capture.js";

// Every character is 0.6 em wide.
function fakeContext() {
  return {
    font: "",
    measureText(text) {
      const size = Number(/(\d+)px/.exec(this.font)[1]);
      return { width: Array.from(text).length * size * 0.6 };
    },
  };
}

const OPTIONS = { family: "x", weight: 700, maxWidth: 640 };

test("a short name stays on one line at the largest size", () => {
  const result = fitName(fakeContext(), "Mai", OPTIONS);
  assert.deepEqual(result.lines, ["Mai"]);
  assert.equal(result.size, 124);
});

test("a name of up to the one-line limit shrinks to fit the width instead of wrapping", () => {
  const name = "x".repeat(NAME_ONE_LINE_MAX);
  const ctx = fakeContext();
  const result = fitName(ctx, name, OPTIONS);
  assert.deepEqual(result.lines, [name]);
  ctx.font = `700 ${result.size}px x`;
  assert.ok(ctx.measureText(name).width <= OPTIONS.maxWidth);
  assert.ok(result.size > 36);
});

test("a longer name wraps into two lines that fit", () => {
  const name = "Cửa hàng hoa Nắng Mai Xinh Xắn Online";
  assert.ok(Array.from(name).length > NAME_ONE_LINE_MAX);
  const ctx = fakeContext();
  const result = fitName(ctx, name, OPTIONS);
  assert.equal(result.lines.length, 2);
  assert.equal(result.lines.join(" "), name);
  ctx.font = `700 ${result.size}px x`;
  result.lines.forEach((line) => assert.ok(ctx.measureText(line).width <= OPTIONS.maxWidth));
});
