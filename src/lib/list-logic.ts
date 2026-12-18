import type { Claim, Item } from "./mitbring-api";

export const NO_CATEGORY = "Sonstiges";

// ---------------------------------------------------------------------------
// Optimistic changes: the list shows an action at once, the next load from the
// sheet confirms it. Items and claims made here carry a temporary id until then.

const TEMP_PREFIX = "tmp-";
let tempCounter = 0;
export const tempId = () => `${TEMP_PREFIX}${Date.now().toString(36)}-${++tempCounter}`;
/** True for an item or claim the sheet has not confirmed yet. */
export const isTemp = (id: string) => id.startsWith(TEMP_PREFIX);

const mapItem = (items: Item[], itemId: string, change: (item: Item) => Item) =>
  items.map((i) => (i.itemId === itemId ? change(i) : i));

export function withBought(items: Item[], itemId: string, claimId: string, bought: boolean) {
  return mapItem(items, itemId, (i) => ({
    ...i,
    claims: i.claims.map((c) => (c.claimId === claimId ? { ...c, bought } : c)),
  }));
}

export function withoutClaim(items: Item[], itemId: string, claimId: string) {
  return mapItem(items, itemId, (i) => ({
    ...i,
    claims: i.claims.filter((c) => c.claimId !== claimId),
  }));
}

export function withClaim(items: Item[], itemId: string, claim: Claim) {
  return mapItem(items, itemId, (i) => ({ ...i, claims: [...i.claims, claim] }));
}

export function withClaimPatch(
  items: Item[],
  itemId: string,
  claimId: string,
  patch: Partial<Pick<Claim, "name" | "qty" | "note">>,
) {
  return mapItem(items, itemId, (i) => ({
    ...i,
    claims: i.claims.map((c) => (c.claimId === claimId ? { ...c, ...patch } : c)),
  }));
}

/** The most a claim can hold without the item being over-claimed. */
export function maxClaimQty(item: Item, claimId: string): number {
  const others = item.claims.reduce((sum, c) => sum + (c.claimId === claimId ? 0 : c.qty), 0);
  return Math.max(1, item.neededQty - others);
}

export function withoutItem(items: Item[], itemId: string) {
  return items.filter((i) => i.itemId !== itemId);
}

export function withItemPatch(
  items: Item[],
  itemId: string,
  patch: Partial<Pick<Item, "category" | "itemName" | "note" | "neededQty">>,
) {
  return mapItem(items, itemId, (i) => ({ ...i, ...patch }));
}

export function withItem(items: Item[], item: Item) {
  return [...items, item];
}

/** The "besorgt" box is a control only in "Meine", and only on your own claims. */
export function canToggleBought(
  claim: Pick<Claim, "name" | "claimId">,
  name: string,
  inMine: boolean,
) {
  return inMine && !isTemp(claim.claimId) && sameName(claim.name, name);
}

export function claimedQty(item: Item): number {
  return item.claims.reduce((sum, c) => sum + c.qty, 0);
}

/** How many pieces nobody has signed up for yet. */
export function openQty(item: Item): number {
  return Math.max(0, item.neededQty - claimedQty(item));
}

/** "Baguette" for one piece, "3× Baguette" for more. */
export function itemLabel(item: Pick<Item, "itemName" | "neededQty">): string {
  return item.neededQty > 1 ? `${item.neededQty}× ${item.itemName}` : item.itemName;
}

/** Adding an item and bringing it yourself: the full needed amount unless a smaller one was picked. */
export function selfClaimQty(picked: number | null, neededQty: number): number {
  return Math.max(1, Math.min(picked ?? neededQty, neededQty));
}

export function progress(items: Item[]) {
  const needed = items.reduce((sum, i) => sum + i.neededQty, 0);
  const claimed = items.reduce((sum, i) => sum + Math.min(i.neededQty, claimedQty(i)), 0);
  return { needed, claimed, percent: needed === 0 ? 0 : Math.round((claimed / needed) * 100) };
}

export function categoryOf(item: Item): string {
  return item.category || NO_CATEGORY;
}

export function categories(items: Item[]): string[] {
  return [...new Set(items.map(categoryOf))];
}

/** Dates arrive as "2026-12-31", as an ISO timestamp from the sheet, or as free text. */
export function formatDate(date: string): string {
  const d = date.trim();
  if (!d) return "";
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (plain) return `${plain[3]}.${plain[2]}.${plain[1]}`;
  if (/^\d{4}-\d{2}-\d{2}T/.test(d)) {
    const parsed = new Date(d);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString("de-DE", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: "Europe/Berlin",
      });
    }
  }
  return d;
}

/** With a name it is a personal invitation: the link fills in the guest's name. */
export function inviteText(title: string, date: string, url: string, name = ""): string {
  const when = formatDate(date);
  const hello = name.trim() ? `Hallo ${name.trim()}!` : "Hallo!";
  return `${hello} 🎉 Für „${title}“${when ? ` am ${when}` : ""} gibt es eine Mitbringliste. Trag bitte hier ein, was du mitbringst:\n${url}`;
}

/** ?fuer= fills in the name once; the list page removes it again at once. */
export function inviteUrl(origin: string, listId: string, name = ""): string {
  const base = `${origin}/?list=${encodeURIComponent(listId)}`;
  return name.trim() ? `${base}&fuer=${encodeURIComponent(name.trim())}` : base;
}

/** "Noch 1 von 5 offen": the rest is always neededQty minus all claimed pieces. */
export function openLabel(item: Item): string {
  return `Noch ${openQty(item)} von ${item.neededQty} offen`;
}

/** Names match regardless of case and surrounding spaces; an empty name matches nobody. */
export function sameName(a: string, b: string): boolean {
  const x = a.trim().toLocaleLowerCase("de");
  return x !== "" && x === b.trim().toLocaleLowerCase("de");
}

/** Every claim the given guest took over, with its item. */
export function myClaims(items: Item[], name: string) {
  return items.flatMap((item) =>
    item.claims.filter((claim) => sameName(claim.name, name)).map((claim) => ({ item, claim })),
  );
}

/** Admins may edit and delete every item, guests only the ones they added. */
export function canEditItem(item: Pick<Item, "createdBy">, name: string, isAdmin: boolean) {
  return isAdmin || sameName(item.createdBy, name);
}

/** The needed amount can never drop below 1 or below what is already claimed. */
export function minNeededQty(item: Item): number {
  return Math.max(1, claimedQty(item));
}

/** Checklist for a notes app: "- [ ] 2x Nudelsalat (Salate) – Notiz: ohne Mayo". */
export function shoppingList(title: string, items: Item[], name: string): string {
  const lines = myClaims(items, name).map(({ item, claim }) => {
    const notes = [item.note.trim(), claim.note.trim()].filter(Boolean).join("; ");
    return `- [${claim.bought ? "x" : " "}] ${claim.qty}x ${item.itemName}${
      item.category ? ` (${item.category})` : ""
    }${notes ? ` – Notiz: ${notes}` : ""}`;
  });
  return [`Einkaufsliste${title ? ` – ${title}` : ""}`, ...lines].join("\n");
}

const ACTION_LABELS: Record<string, string> = {
  additem: "Hinzugefügt",
  updateitem: "Bearbeitet",
  deleteitem: "Gelöscht",
  claimitem: "Übernommen",
  unclaimitem: "Ausgetragen",
  togglebought: "Besorgt-Status",
  createlist: "Liste erstellt",
};

export function actionLabel(action: string): string {
  return ACTION_LABELS[action.trim().toLowerCase()] ?? action;
}

/** Keeps the entries whose name, list, action or details contain the search text. */
export function filterLogs<
  T extends { actorName: string; listTitle: string; action: string; details: string },
>(logs: T[], search: string): T[] {
  const q = search.trim().toLocaleLowerCase("de");
  if (!q) return logs;
  return logs.filter((l) =>
    [l.actorName, l.listTitle, actionLabel(l.action), l.details].some((v) =>
      v.toLocaleLowerCase("de").includes(q),
    ),
  );
}

export function formatTimestamp(timestamp: string): string {
  const t = timestamp.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) {
    const parsed = new Date(t);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleString("de-DE", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/Berlin",
      });
    }
  }
  return t;
}
