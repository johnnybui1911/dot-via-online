import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_THEME, resolveTheme, themeFromSearch } from "./theme-ids.js";

test("resolveTheme keeps valid ids and falls back to the default", () => {
  assert.equal(resolveTheme("gentle"), "gentle");
  assert.equal(resolveTheme("courtyard"), "courtyard");
  for (const bad of ["", "Gentle", "night", null, undefined, "__proto__"]) assert.equal(resolveTheme(bad), DEFAULT_THEME);
});

test("themeFromSearch reads ?theme= and falls back on invalid values", () => {
  assert.equal(themeFromSearch("?theme=gentle"), "gentle");
  assert.equal(themeFromSearch("?a=1&theme=courtyard"), "courtyard");
  assert.equal(themeFromSearch("?theme=nope"), DEFAULT_THEME);
  assert.equal(themeFromSearch("?theme="), DEFAULT_THEME);
  assert.equal(themeFromSearch("?other=1"), null);
  assert.equal(themeFromSearch(""), null);
});
