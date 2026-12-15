// Call only from effects or event handlers: localStorage does not exist during SSR.
export const ADMIN_KEY_STORAGE = "mitbringliste_admin_key";
export const NAME_STORAGE = "mitbringliste_name";
export const THEME_STORAGE = "packin_theme";

export function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Private mode or blocked storage: the app still works, it just forgets.
  }
}
