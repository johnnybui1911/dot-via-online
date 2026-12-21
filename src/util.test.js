import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanLine, escapeHtml } from "./util.js";

test("escapeHtml neutralises markup and both quote styles", () => {
  assert.equal(escapeHtml(`<img src=x onerror="a('b')">&`), "&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;");
  assert.equal(escapeHtml("Khang Nguyên Store"), "Khang Nguyên Store");
});

test("cleanLine collapses whitespace and trims", () => {
  assert.equal(cleanLine("  Hôm   nay\n\tvui  ", 40), "Hôm nay vui");
  assert.equal(cleanLine(undefined, 40), "");
  assert.equal(cleanLine("   ", 40), "");
});

test("cleanLine caps by characters, not UTF-16 units", () => {
  assert.equal(cleanLine("a".repeat(60), 40).length, 40);
  assert.equal(Array.from(cleanLine("😀".repeat(50), 40)).length, 40);
  // Decomposed input is normalised first so a diacritic counts as part of its letter.
  assert.equal(cleanLine("e\u0302\u0301".repeat(50), 40), "ế".repeat(40));
});

test("cleanLine does not leave a trailing space at the cut", () => {
  assert.equal(cleanLine("abc def", 4), "abc");
});
