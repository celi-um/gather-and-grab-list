// PackSplit: shared costs, always in whole cents. The same splitting rules run in
// apps-script/Code.gs, which recomputes every split before it saves it.
import { myClaims, sameName } from "./list-logic";
import type {
  Expense,
  Item,
  ListData,
  ListMode,
  Payment,
  PaymentMethod,
  PaypalLink,
  Rename,
  Split,
  SplitType,
} from "./mitbring-api";

export const MAX_CENTS = 10_000_000; // 100.000 €
export const MAX_SHARES = 99;
/** At most this many people one person pays for in a list (Code.gs has the same cap). */
export const MAX_HEADCOUNT = 10;

/** How many people someone pays for in this list (e.g. 2 with a partner); 1 if not set. */
export const headcountOf = (headcounts: { name: string; count: number }[], name: string) =>
  headcounts.find((h) => sameName(h.name, name))?.count ?? 1;
export const PAYMENT_METHODS: PaymentMethod[] = ["PayPal", "Bar", "Überweisung", "Sonstiges"];

export const MODE_LABELS: Record<ListMode, string> = {
  both: "Mitbringliste + PackSplit",
  potluck: "Nur Mitbringliste",
  splitwise: "Nur PackSplit",
};

// ---------------------------------------------------------------------------
// Euro <-> cents

/** "12,50", "12.5", "1.234,56", "€ 7" → cents; null when it is no amount. */
export function parseEuro(input: string): number | null {
  let s = input.replace(/[\s\u00a0€]/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d+([.,]\d{1,2})?$/.test(s)) s = s.replace(",", ".");
  else return null;
  const [whole = "0", frac = ""] = s.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents <= MAX_CENTS ? cents : null;
}

const group = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** 123456 → "1.234,56 €" */
export function formatEuro(cents: number): string {
  const c = Math.abs(Math.round(cents));
  return `${cents < 0 ? "-" : ""}${group(Math.floor(c / 100))},${String(c % 100).padStart(2, "0")} €`;
}

/** 1250 → "12,50" for an input field. */
export function centsToInput(cents: number): string {
  return formatEuro(cents).replace(" €", "");
}

// ---------------------------------------------------------------------------
// Splitting

export type SplitEntry = { name: string; shares?: number; amountCents?: number };

/**
 * Splits totalCents by weight: everyone gets their rounded-down part, then the
 * cents left over go to the largest remainders, ties to whoever is listed first.
 */
function distribute(totalCents: number, entries: { name: string; weight: number }[]) {
  const sum = entries.reduce((a, e) => a + e.weight, 0);
  const rows = entries.map((e, i) => ({
    name: e.name,
    weight: e.weight,
    cents: Math.floor((totalCents * e.weight) / sum),
    rest: (totalCents * e.weight) % sum,
    i,
  }));
  const left = totalCents - rows.reduce((a, r) => a + r.cents, 0);
  const order = [...rows].sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let k = 0; k < left; k++) {
    const row = order[k];
    if (row) row.cents += 1;
  }
  return rows;
}

export type SplitResult = { splits: Split[]; error: string | null };

/** The split as the sheet will save it, or the reason it cannot be saved yet. */
export function computeSplits(
  type: SplitType,
  totalCents: number,
  entries: SplitEntry[],
): SplitResult {
  const people = entries.map((e) => ({ ...e, name: e.name.trim() })).filter((e) => e.name !== "");
  if (totalCents <= 0) return { splits: [], error: "Bitte einen Betrag über 0 € eingeben." };

  if (type === "equal") {
    if (!people.length) return { splits: [], error: "Bitte mindestens eine Person auswählen." };
    const rows = distribute(
      totalCents,
      people.map((p) => ({ name: p.name, weight: 1 })),
    );
    return { splits: rows.map((r) => ({ name: r.name, amountCents: r.cents })), error: null };
  }

  if (type === "shares") {
    const weighted = people
      .map((p) => ({ name: p.name, weight: p.shares ?? 0 }))
      .filter((p) => Number.isInteger(p.weight) && p.weight > 0 && p.weight <= MAX_SHARES);
    if (!weighted.length)
      return { splits: [], error: "Bitte mindestens einer Person einen Anteil geben." };
    const rows = distribute(totalCents, weighted);
    return {
      splits: rows.map((r) => ({ name: r.name, shares: r.weight, amountCents: r.cents })),
      error: null,
    };
  }

  const exact = people
    .map((p) => ({ name: p.name, amountCents: p.amountCents ?? 0 }))
    .filter((p) => p.amountCents > 0);
  const left = exactRemainder(totalCents, exact);
  if (!exact.length || left !== 0) {
    return {
      splits: exact,
      error:
        left > 0
          ? `Noch ${formatEuro(left)} zu verteilen`
          : `${formatEuro(-left)} zu viel verteilt`,
    };
  }
  return { splits: exact, error: null };
}

/** For "exact": how many cents are still unassigned (negative: too many). */
export function exactRemainder(totalCents: number, entries: { amountCents?: number }[]): number {
  return totalCents - entries.reduce((a, e) => a + (e.amountCents ?? 0), 0);
}

export function splitSummary(expense: Pick<Expense, "splitType" | "splits">): string {
  const n = expense.splits.length;
  const people = `${n} ${n === 1 ? "Person" : "Personen"}`;
  if (expense.splitType === "exact") return `exakt auf ${people}`;
  if (expense.splitType === "shares") return `nach Anteilen auf ${people}`;
  return `gleichmäßig auf ${people}`;
}

// ---------------------------------------------------------------------------
// Balances and settling up

/** Positive cents: gets money back. Negative: still owes. */
export type Balance = { name: string; cents: number };
export type Transfer = { from: string; to: string; amountCents: number };

const key = (name: string) => name.trim().toLocaleLowerCase("de");

/**
 * Net balance per person: what they paid for others minus their own share, plus
 * payments they made, minus payments they received. Always sums to zero.
 */
export function balances(expenses: Expense[], payments: Payment[]): Balance[] {
  const map = new Map<string, Balance>();
  const add = (name: string, cents: number) => {
    const k = key(name);
    if (!k) return;
    const b = map.get(k) ?? { name: name.trim(), cents: 0 };
    b.cents += cents;
    map.set(k, b);
  };
  for (const e of expenses) {
    // The payer is credited with the sum of the shares, so the total stays at zero
    // even if a saved expense and its shares ever disagree.
    let shared = 0;
    for (const s of e.splits) {
      add(s.name, -s.amountCents);
      shared += s.amountCents;
    }
    add(e.paidBy, shared);
  }
  for (const p of payments) {
    add(p.fromName, p.amountCents);
    add(p.toName, -p.amountCents);
  }
  return [...map.values()].sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name, "de"));
}

/** The balance of one person; 0 when they have none. */
export function balanceOf(list: Balance[], name: string): number {
  return list.find((b) => sameName(b.name, name))?.cents ?? 0;
}

/** Greedy: the largest debt is paid to the largest credit until everyone is even. */
export function simplifyDebts(list: Balance[]): Transfer[] {
  const byAmount = (a: Balance, b: Balance) =>
    b.cents - a.cents || a.name.localeCompare(b.name, "de");
  const creditors = list.filter((b) => b.cents > 0).map((b) => ({ ...b }));
  const debtors = list.filter((b) => b.cents < 0).map((b) => ({ name: b.name, cents: -b.cents }));
  const out: Transfer[] = [];
  while (creditors.length && debtors.length) {
    creditors.sort(byAmount);
    debtors.sort(byAmount);
    const c = creditors[0];
    const d = debtors[0];
    if (!c || !d) break;
    const amount = Math.min(c.cents, d.cents);
    out.push({ from: d.name, to: c.name, amountCents: amount });
    c.cents -= amount;
    d.cents -= amount;
    if (c.cents === 0) creditors.shift();
    if (d.cents === 0) debtors.shift();
  }
  return out;
}

// ---------------------------------------------------------------------------
// PayPal.me

/**
 * "paypal.me/anna", "https://www.paypal.com/paypalme/anna", "@anna", "anna" → "anna".
 * Any other site, or a name PayPal would not allow (letters and digits, up to 20), → null.
 */
export function paypalUser(raw: string): string | null {
  let s = raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "");
  const prefix = /^(paypal\.me\/|paypal\.com\/paypalme\/)/i.exec(s);
  if (prefix) s = s.slice(prefix[0].length);
  else if (s.includes("/") || s.includes(".")) return null;
  const user = s.replace(/^@/, "").split(/[/?#]/)[0] ?? "";
  return /^[A-Za-z0-9]{1,20}$/.test(user) ? user : null;
}

/** https://paypal.me/anna/12.50EUR */
export function paypalUrl(link: string, cents: number): string | null {
  const user = paypalUser(link);
  if (!user || cents <= 0) return null;
  return `https://paypal.me/${user}/${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}EUR`;
}

export function linkFor(links: { name: string; paypalLink: string }[], name: string) {
  return links.find((l) => sameName(l.name, name))?.paypalLink ?? "";
}

/** The settle-up message for a WhatsApp group. */
export function settleText(
  title: string,
  transfers: Transfer[],
  links: { name: string; paypalLink: string }[],
): string {
  const head = `💸 Ausgleich${title ? ` – ${title}` : ""}`;
  if (!transfers.length) return `${head}\nAlles ausgeglichen – niemand muss etwas zahlen. 🎉`;
  const lines = transfers.map((t) => {
    const url = paypalUrl(linkFor(links, t.to), t.amountCents);
    return `• ${t.from} → ${t.to}: ${formatEuro(t.amountCents)}${url ? `\n  PayPal: ${url}` : ""}`;
  });
  return [head, ...lines].join("\n");
}

// ---------------------------------------------------------------------------
// Who is part of it, who may change what

/** Every name that appears anywhere in the list, once, sorted. */
export function knownNames(data: ListData, ...extra: string[]): string[] {
  const names = new Map<string, string>();
  const add = (n: string) => {
    const k = key(n);
    if (k && !names.has(k)) names.set(k, n.trim());
  };
  extra.forEach(add);
  for (const item of data.items) {
    add(item.createdBy);
    item.claims.forEach((c) => add(c.name));
  }
  for (const e of data.expenses) {
    add(e.paidBy);
    e.splits.forEach((s) => add(s.name));
  }
  for (const p of data.payments) {
    add(p.fromName);
    add(p.toName);
  }
  data.paypalLinks.forEach((l) => add(l.name));
  data.members.forEach(add);
  return [...names.values()].sort((a, b) => a.localeCompare(b, "de"));
}

/** The admin renamed this device's name: the new one, else null. */
export function renamedTo(renames: Rename[], name: string): string | null {
  const hit = renames.find((r) => sameName(r.from, name) && !sameName(r.to, name));
  return hit ? hit.to : null;
}

/** A change of this person's link that waits for the admin; "" when there is none. */
export function requestFor(links: PaypalLink[], name: string): string {
  return links.find((l) => sameName(l.name, name))?.paypalRequest ?? "";
}

/** Guests act only for themselves: an expense is theirs when they paid it. The admin may do all. */
export function canEditExpense(e: Pick<Expense, "paidBy">, name: string, isAdmin: boolean) {
  return isAdmin || sameName(e.paidBy, name);
}

/** A payment is the guest's when they paid or received it. The admin may do all. */
export function canDeletePayment(
  p: Pick<Payment, "fromName" | "toName">,
  name: string,
  isAdmin: boolean,
) {
  return isAdmin || sameName(p.fromName, name) || sameName(p.toName, name);
}

/** The guest's own claims that no expense points to yet: what "Wofür" offers. */
export function linkableClaims(items: Item[], expenses: Expense[], name: string) {
  const linked = new Set(expenses.map((e) => e.linkedClaimId).filter(Boolean));
  return myClaims(items, name)
    .filter(({ claim }) => !linked.has(claim.claimId))
    .map(({ item, claim }) => ({
      itemId: item.itemId,
      claimId: claim.claimId,
      label: claim.qty > 1 ? `${claim.qty}× ${item.itemName}` : item.itemName,
    }));
}

/** Newest first: by date, then by when it was entered. */
export function byNewest<T extends { createdAt: string }>(rows: T[], date: (row: T) => string) {
  return [...rows].sort(
    (a, b) => date(b).localeCompare(date(a)) || b.createdAt.localeCompare(a.createdAt),
  );
}

export const todayIso = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// ---------------------------------------------------------------------------
// Optimistic changes to the finance part of a list

export const withExpense = (d: ListData, e: Expense): ListData => ({
  ...d,
  expenses: [...d.expenses, e],
});
export const withoutExpense = (d: ListData, expenseId: string): ListData => ({
  ...d,
  expenses: d.expenses.filter((e) => e.expenseId !== expenseId),
});
export const withExpenseChange = (
  d: ListData,
  expenseId: string,
  change: Partial<Expense>,
): ListData => ({
  ...d,
  expenses: d.expenses.map((e) => (e.expenseId === expenseId ? { ...e, ...change } : e)),
});
export const withPayment = (d: ListData, p: Payment): ListData => ({
  ...d,
  payments: [...d.payments, p],
});
export const withoutPayment = (d: ListData, paymentId: string): ListData => ({
  ...d,
  payments: d.payments.filter((p) => p.paymentId !== paymentId),
});
export const withPaypalLink = (d: ListData, name: string, paypalLink: string): ListData => ({
  ...d,
  paypalLinks: [
    ...d.paypalLinks.filter((l) => !sameName(l.name, name)),
    ...(paypalLink ? [{ name, paypalLink, paypalRequest: "" }] : []),
  ],
});
export const hasCostsDone = (d: ListData, name: string) =>
  d.costsDone.some((n) => sameName(n, name));
export const withCostsDone = (d: ListData, name: string, done: boolean): ListData => ({
  ...d,
  costsDone: [...d.costsDone.filter((n) => !sameName(n, name)), ...(done ? [name] : [])],
});

/** A guest asks to change their link (or takes the request back with ""). */
export const withPaypalRequest = (d: ListData, name: string, paypalRequest: string): ListData => {
  const current = d.paypalLinks.find((l) => sameName(l.name, name));
  const paypalLink = current?.paypalLink ?? "";
  return {
    ...d,
    paypalLinks: [
      ...d.paypalLinks.filter((l) => !sameName(l.name, name)),
      ...(paypalLink || paypalRequest
        ? [{ name: current?.name ?? name, paypalLink, paypalRequest }]
        : []),
    ],
  };
};
