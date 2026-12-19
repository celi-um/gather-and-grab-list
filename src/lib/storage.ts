// Call only from effects, event handlers or query functions: storage does not exist during SSR.
export const ADMIN_KEY_STORAGE = "mitbringliste_admin_key";
export const NAME_STORAGE = "mitbringliste_name";
export const THEME_STORAGE = "packin_theme";

const CACHE_PREFIX = "packin_cache_";
// "2": since PackSplit a list also holds mode, expenses and payments; "3": members and renames;
// "4": costsDone; "5": headcounts; "6": dueDate. Older copies are ignored.
export const ADMIN_LISTS_CACHE = "adminLists3";
export const listCacheKey = (listId: string) => `list6_${listId}`;

/** Per-tab memory (survives a reload, not a new tab): the open tab, filters. */
export const listTabStorage = (listId: string) => `packin_tab_${listId}`;
export const listViewStorage = (listId: string) => `packin_view_${listId}`;
export const splitTabStorage = (listId: string) => `packin_split_tab_${listId}`;
export const listCategoryStorage = (listId: string) => `packin_category_${listId}`;
export const ADMIN_TAB_STORAGE = "packin_admin_tab";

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

export function readSession(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeSession(key: string, value: string | null) {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    // Same as writeStored: forgetting is fine.
  }
}

/** The last answer the server gave, with the time it arrived. */
export type Cached<T> = { data: T; savedAt: number };

export function readCache<T>(key: string): Cached<T> | null {
  const raw = readStored(CACHE_PREFIX + key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Cached<T>>;
    if (parsed && typeof parsed.savedAt === "number" && parsed.data !== undefined) {
      return { data: parsed.data, savedAt: parsed.savedAt };
    }
  } catch {
    // A broken entry is as good as none.
  }
  return null;
}

export function writeCache(key: string, data: unknown) {
  // Runs inside query functions, which never run during SSR; guard anyway.
  if (typeof window === "undefined") return;
  writeStored(CACHE_PREFIX + key, JSON.stringify({ data, savedAt: Date.now() }));
}

export function clearCache(key: string) {
  writeStored(CACHE_PREFIX + key, null);
}
