// The owner's Google Apps Script web app: the only backend of this app.
const API_URL =
  "https://script.google.com/macros/s/AKfycbwXwyvso6TiTAhD5qz4Rf0DPDF1mZWgHAD5u2PssCUoeO_ZXS4BimCazj93U1AosbFD/exec";

export type Claim = { claimId: string; name: string; qty: number; note: string; bought: boolean };
export type Item = {
  itemId: string;
  category: string;
  itemName: string;
  note: string;
  neededQty: number;
  /** Name of the guest who added the item; "" when unknown. */
  createdBy: string;
  claims: Claim[];
};
export type ListMode = "both" | "potluck" | "splitwise";
export type FinanceStatus = "open" | "settled";
export type ListInfo = {
  listId: string;
  title: string;
  date: string;
  mode: ListMode;
  financeStatus: FinanceStatus;
  settledAt: string;
  /** "2026-12-31"; "" = no payment deadline set. */
  dueDate: string;
};

export type SplitType = "equal" | "exact" | "shares";
/** One person's part of an expense, in cents; shares only for "shares". */
export type Split = { name: string; amountCents: number; shares?: number };
export type Expense = {
  expenseId: string;
  title: string;
  amountCents: number;
  paidBy: string;
  splitType: SplitType;
  splits: Split[];
  /** "2026-12-31" */
  date: string;
  note: string;
  linkedItemId: string;
  linkedClaimId: string;
  createdBy: string;
  createdAt: string;
};
export type PaymentMethod = "PayPal" | "Bar" | "Überweisung" | "Sonstiges";
export type Payment = {
  paymentId: string;
  fromName: string;
  toName: string;
  amountCents: number;
  method: PaymentMethod;
  paidAt: string;
  note: string;
  createdBy: string;
  createdAt: string;
};
/** paypalRequest: a change the guest asked for and the admin has not decided yet. */
export type PaypalLink = { name: string; paypalLink: string; paypalRequest: string };
/** The admin renamed a person: devices still using the old name switch over. */
export type Rename = { from: string; to: string };
export type ListData = {
  list: ListInfo;
  items: Item[];
  expenses: Expense[];
  payments: Payment[];
  paypalLinks: PaypalLink[];
  /** Names of the people the admin (or their own entries) added to this list. */
  members: string[];
  renames: Rename[];
  /** Who said "all my costs are in"; the admin settles up when it fits. */
  costsDone: string[];
  /** People who pay for more than themselves here (e.g. 2 with a partner); others count 1. */
  headcounts: Headcount[];
};
export type Headcount = { name: string; count: number };
/** A small profile without an account, the same in every list. */
export type Person = {
  personId: string;
  name: string;
  paypalLink: string;
  paypalRequest: string;
  paypalRequestedAt: string;
  listIds: string[];
  /** Lists in which this person pays for more than one (missing: 1). */
  headcounts: { listId: string; count: number }[];
};
export type LogEntry = {
  timestamp: string;
  listId: string;
  listTitle: string;
  action: string;
  actorName: string;
  isAdmin: boolean;
  details: string;
};

/** An error the script itself reported (wrong password, list not found, ...). */
export class ApiError extends Error {}

const str = (v: unknown): string =>
  v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
const qty = (v: unknown): number => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 1;
};
// Sheet cells arrive as booleans or as text such as "TRUE".
const bool = (v: unknown): boolean =>
  v === true ||
  v === 1 ||
  (typeof v === "string" && ["true", "1", "ja"].includes(v.trim().toLowerCase()));
const arr = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v)
    ? (v.filter((x) => x && typeof x === "object") as Record<string, unknown>[])
    : [];

async function parse(res: Response): Promise<Record<string, unknown>> {
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error("Ungültige Antwort vom Server");
  }
  if (!data || typeof data !== "object") throw new Error("Ungültige Antwort vom Server");
  const rec = data as Record<string, unknown>;
  if (rec["error"]) throw new ApiError(str(rec["error"]));
  if (rec["success"] === false) throw new ApiError("Das hat leider nicht geklappt.");
  return rec;
}

async function get(params: Record<string, string>) {
  const res = await fetch(`${API_URL}?${new URLSearchParams(params).toString()}`, {
    redirect: "follow",
  });
  return parse(res);
}

async function post(body: Record<string, unknown>) {
  // text/plain keeps the request "simple", so the browser sends no CORS preflight.
  const res = await fetch(API_URL, {
    method: "POST",
    redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(body),
  });
  return parse(res);
}

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;
/** Whole cents, never negative. */
const cents = (v: unknown): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

function toListInfo(raw: Record<string, unknown>): ListInfo {
  return {
    listId: str(raw["listId"]),
    title: str(raw["title"]),
    date: str(raw["date"]),
    // Lists from before PackSplit have no mode: they get both.
    mode: oneOf(raw["mode"], ["both", "potluck", "splitwise"] as const, "both"),
    financeStatus: raw["financeStatus"] === "settled" ? "settled" : "open",
    settledAt: str(raw["settledAt"]),
    dueDate: str(raw["dueDate"]),
  };
}

function toExpense(e: Record<string, unknown>): Expense {
  return {
    expenseId: str(e["expenseId"]),
    title: str(e["title"]),
    amountCents: cents(e["amountCents"]),
    paidBy: str(e["paidBy"]).trim(),
    splitType: oneOf(e["splitType"], ["equal", "exact", "shares"] as const, "equal"),
    splits: arr(e["splits"]).map((s) => ({
      name: str(s["name"]).trim(),
      amountCents: cents(s["amountCents"]),
      ...(s["shares"] !== undefined ? { shares: Number(s["shares"]) || 0 } : {}),
    })),
    date: str(e["date"]),
    note: str(e["note"]),
    linkedItemId: str(e["linkedItemId"]),
    linkedClaimId: str(e["linkedClaimId"]),
    createdBy: str(e["createdBy"]).trim(),
    createdAt: str(e["createdAt"]),
  };
}

function toPayment(p: Record<string, unknown>): Payment {
  return {
    paymentId: str(p["paymentId"]),
    fromName: str(p["fromName"]).trim(),
    toName: str(p["toName"]).trim(),
    amountCents: cents(p["amountCents"]),
    method: oneOf(p["method"], ["PayPal", "Bar", "Überweisung", "Sonstiges"] as const, "Sonstiges"),
    paidAt: str(p["paidAt"]),
    note: str(p["note"]),
    createdBy: str(p["createdBy"]).trim(),
    createdAt: str(p["createdAt"]),
  };
}

export async function fetchList(listId: string): Promise<ListData> {
  const data = await get({ listId });
  const list = (data["list"] ?? {}) as Record<string, unknown>;
  return {
    list: toListInfo(list),
    expenses: arr(data["expenses"]).map(toExpense),
    payments: arr(data["payments"]).map(toPayment),
    paypalLinks: arr(data["paypalLinks"])
      .map((l) => ({
        name: str(l["name"]).trim(),
        paypalLink: str(l["paypalLink"]),
        paypalRequest: str(l["paypalRequest"]),
      }))
      .filter((l) => l.name && (l.paypalLink || l.paypalRequest)),
    members: (Array.isArray(data["members"]) ? (data["members"] as unknown[]) : [])
      .map((n) => str(n).trim())
      .filter(Boolean),
    costsDone: (Array.isArray(data["costsDone"]) ? (data["costsDone"] as unknown[]) : [])
      .map((n) => str(n).trim())
      .filter(Boolean),
    headcounts: arr(data["headcounts"])
      .map((h) => ({ name: str(h["name"]).trim(), count: Math.round(Number(h["count"]) || 1) }))
      .filter((h) => h.name && h.count > 1),
    renames: arr(data["renames"])
      .map((r) => ({ from: str(r["from"]).trim(), to: str(r["to"]).trim() }))
      .filter((r) => r.from && r.to),
    items: arr(data["items"]).map((it) => ({
      itemId: str(it["itemId"]),
      category: str(it["category"]).trim(),
      itemName: str(it["itemName"]),
      note: str(it["note"]),
      neededQty: qty(it["neededQty"]),
      createdBy: str(it["createdBy"]).trim(),
      claims: arr(it["claims"]).map((c) => ({
        claimId: str(c["claimId"]),
        name: str(c["name"]),
        qty: qty(c["qty"]),
        note: str(c["note"]),
        bought: bool(c["bought"]),
      })),
    })),
  };
}

/** Rejects with an ApiError when the script does not accept the password. */
export async function verifyAdmin(adminKey: string): Promise<void> {
  await get({ action: "verifyAdmin", adminKey });
}

export async function fetchAdminLists(adminKey: string): Promise<ListInfo[]> {
  const data = await get({ action: "adminLists", adminKey });
  return arr(data["lists"]).map(toListInfo);
}

/** Newest entries first; entries whose time cannot be read keep the script's order. */
export async function fetchActivityLog(adminKey: string, listId: string): Promise<LogEntry[]> {
  const data = await get({
    action: "getActivityLog",
    adminKey,
    ...(listId ? { listId } : {}),
  });
  const time = (e: LogEntry) => Date.parse(e.timestamp) || 0;
  return arr(data["logs"])
    .map((l) => ({
      timestamp: str(l["timestamp"]),
      listId: str(l["listId"]),
      listTitle: str(l["listTitle"]),
      action: str(l["action"]),
      actorName: str(l["actorName"]).trim(),
      isAdmin: bool(l["isAdmin"]),
      details: str(l["details"]),
    }))
    .sort((a, b) => time(b) - time(a));
}

export async function createList(input: {
  adminKey: string;
  title: string;
  date: string;
  mode: ListMode;
  actorName: string;
}) {
  const data = await post({ action: "createList", ...input });
  return str(data["listId"]);
}

export function updateListMode(input: {
  adminKey: string;
  listId: string;
  mode: ListMode;
  actorName: string;
}) {
  return post({ action: "updateListMode", ...input });
}

/** Admin only: change who brings how many (a guest without the app, a typo). */
export function updateClaim(input: {
  adminKey: string;
  listId: string;
  itemId: string;
  claimId: string;
  name: string;
  qty: number;
  note: string;
  actorName: string;
}) {
  return post({ action: "updateClaim", ...input });
}

/** adminKey is sent only by a signed-in admin; guests are checked by actorName. */
type Actor = { actorName: string; adminKey?: string };

export type ExpenseInput = Pick<
  Expense,
  "title" | "amountCents" | "paidBy" | "splitType" | "splits" | "date" | "note"
>;

export function addExpense(
  input: ExpenseInput & Actor & { listId: string; linkedItemId: string; linkedClaimId: string },
) {
  return post({ action: "addExpense", ...input });
}

export function updateExpense(input: ExpenseInput & Actor & { listId: string; expenseId: string }) {
  return post({ action: "updateExpense", ...input });
}

export function deleteExpense(input: Actor & { listId: string; expenseId: string }) {
  return post({ action: "deleteExpense", ...input });
}

export type PaymentInput = Pick<
  Payment,
  "fromName" | "toName" | "amountCents" | "method" | "paidAt" | "note"
>;

export function addPayment(input: PaymentInput & Actor & { listId: string }) {
  return post({ action: "addPayment", ...input });
}

export function deletePayment(input: Actor & { listId: string; paymentId: string }) {
  return post({ action: "deletePayment", ...input });
}

/**
 * The link belongs to the person and counts in every list. A guest sets it once; after that
 * the script stores a change as a request for the admin (requested: true). The admin sets it
 * directly; an empty link removes it. cancelRequest takes back the guest's own request.
 */
export async function savePaypalLink(
  input: Actor & { listId: string; name: string; paypalLink: string; cancelRequest?: boolean },
): Promise<{ requested: boolean }> {
  const data = await post({ action: "savePaypalLink", ...input });
  return { requested: data["requested"] === true };
}

function toPerson(p: Record<string, unknown>): Person {
  return {
    personId: str(p["personId"]),
    name: str(p["name"]).trim(),
    paypalLink: str(p["paypalLink"]),
    paypalRequest: str(p["paypalRequest"]),
    paypalRequestedAt: str(p["paypalRequestedAt"]),
    listIds: (Array.isArray(p["listIds"]) ? (p["listIds"] as unknown[]) : []).map(str),
    headcounts: arr(p["headcounts"])
      .map((h) => ({ listId: str(h["listId"]), count: Math.round(Number(h["count"]) || 1) }))
      .filter((h) => h.listId && h.count > 1),
  };
}

/** All people, sorted by name. */
export async function fetchPeople(adminKey: string): Promise<Person[]> {
  const data = await get({ action: "adminPeople", adminKey });
  return arr(data["people"])
    .map(toPerson)
    .filter((p) => p.personId && p.name)
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
}

type AdminActor = { adminKey: string; actorName: string };

/** Creates the person if the name is new (existed: false); with listId also adds them to it. */
export async function addPerson(
  input: AdminActor & { name: string; listId?: string; paypalLink?: string },
): Promise<{ existed: boolean; person: Person }> {
  const data = await post({ action: "addPerson", ...input });
  return {
    existed: data["existed"] === true,
    person: toPerson((data["person"] ?? {}) as Record<string, unknown>),
  };
}

/** A new name is taken over in every list: entries, expenses, splits and payments. */
export async function updatePerson(
  input: AdminActor & { personId: string; name?: string; paypalLink?: string },
): Promise<{ renamedEntries: number }> {
  const data = await post({ action: "updatePerson", ...input });
  return { renamedEntries: Number(data["renamedEntries"]) || 0 };
}

/** Removes the profile and its list memberships; entries under the name stay. */
export function deletePerson(input: AdminActor & { personId: string }) {
  return post({ action: "deletePerson", ...input });
}

export function setMembership(
  input: AdminActor & { personId: string; listId: string; member: boolean; headcount?: number },
) {
  return post({ action: "setMembership", ...input });
}

export function resolvePaypalRequest(input: AdminActor & { personId: string; approve: boolean }) {
  return post({ action: "resolvePaypalRequest", ...input });
}

/** "All my costs are in" (or taken back): for oneself; the admin also for others. */
export function markCostsDone(input: Actor & { listId: string; name: string; done: boolean }) {
  return post({ action: "markCostsDone", ...input });
}

/** Admin only: the payment deadline of one list; "" removes it. */
export function setDueDate(input: Actor & { listId: string; dueDate: string }) {
  return post({ action: "setDueDate", ...input });
}

/** Admin only: "all expenses are in"; reopen makes PackSplit editable again. */
export function settleUp(input: Actor & { listId: string; reopen: boolean }) {
  return post({ action: "settleUp", ...input });
}

export function addItem(input: {
  listId: string;
  category: string;
  itemName: string;
  note: string;
  neededQty: number;
  createdBy: string;
}) {
  // Resolves to the new item's id ("" if the script did not send one).
  return post({ action: "addItem", ...input }).then((data) => str(data["itemId"]));
}

export function claimItem(input: {
  listId: string;
  itemId: string;
  name: string;
  qty: number;
  note: string;
  actorName: string;
}) {
  return post({ action: "claimItem", ...input });
}

export function unclaimItem(input: {
  listId: string;
  itemId: string;
  claimId: string;
  actorName: string;
}) {
  return post({ action: "unclaimItem", ...input });
}

export function toggleBought(input: {
  listId: string;
  itemId: string;
  claimId: string;
  bought: boolean;
  actorName: string;
}) {
  return post({ action: "toggleBought", ...input });
}

/** adminKey is sent only by a signed-in admin; guests are checked by actorName. */
export function deleteItem(input: {
  listId: string;
  itemId: string;
  actorName: string;
  adminKey?: string;
}) {
  return post({ action: "deleteItem", ...input });
}

export function updateItem(input: {
  listId: string;
  itemId: string;
  category: string;
  itemName: string;
  note: string;
  neededQty: number;
  actorName: string;
  adminKey?: string;
}) {
  return post({ action: "updateItem", ...input });
}
