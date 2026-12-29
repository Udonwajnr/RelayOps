/** Harmless preferences only. Tokens and customer data never go into localStorage. */
const PREFIX = 'relayops:';

export function readPreference(name) {
  try {
    return localStorage.getItem(PREFIX + name);
  } catch {
    // Storage can be blocked. Preferences are then not remembered.
    return null;
  }
}
export function savePreference(name, value) {
  try {
    if (value === null) localStorage.removeItem(PREFIX + name);
    else localStorage.setItem(PREFIX + name, value);
  } catch {
    // See above.
  }
}

/** Runs before the first paint, so a light theme does not flash dark. */
export const THEME_SCRIPT = `try{if(localStorage.getItem('${PREFIX}theme')==='light')document.documentElement.dataset.theme='light'}catch{}`;

export function setTheme(theme) {
  if (theme === 'light') document.documentElement.dataset.theme = 'light';
  else delete document.documentElement.dataset.theme;
  savePreference('theme', theme === 'light' ? 'light' : null);
}
export const isLightTheme = () => document.documentElement.dataset.theme === 'light';
