import type { Item } from "./mitbring-api";

export const NO_CATEGORY = "Sonstiges";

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

export function inviteText(title: string, date: string, url: string): string {
  const when = formatDate(date);
  return `Hallo! 🎉 Für „${title}“${when ? ` am ${when}` : ""} gibt es eine Mitbringliste. Trag bitte hier ein, was du mitbringst:\n${url}`;
}
