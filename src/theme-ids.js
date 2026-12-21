// Theme ids and URL parsing, kept apart from the loaders so they can be tested without a bundler.
export const THEME_IDS = ["lacquer", "courtyard", "gentle"];
export const DEFAULT_THEME = "lacquer";

// A valid theme id, or the default for anything else (missing, misspelt, wrong case).
export function resolveTheme(value) {
  return THEME_IDS.includes(value) ? value : DEFAULT_THEME;
}

// The theme a query string asks for: its `?theme=` value (an invalid one means the default), or
// null when the parameter is absent.
export function themeFromSearch(search) {
  const params = new URLSearchParams(search);
  return params.has("theme") ? resolveTheme(params.get("theme")) : null;
}
