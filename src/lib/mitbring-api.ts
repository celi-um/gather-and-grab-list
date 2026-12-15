// The owner's Google Apps Script web app: the only backend of this app.
const API_URL =
  "https://script.google.com/macros/s/AKfycbwXwyvso6TiTAhD5qz4Rf0DPDF1mZWgHAD5u2PssCUoeO_ZXS4BimCazj93U1AosbFD/exec";

export type Claim = { claimId: string; name: string; qty: number; note: string };
export type Item = {
  itemId: string;
  category: string;
  itemName: string;
  note: string;
  neededQty: number;
  claims: Claim[];
};
export type ListInfo = { listId: string; title: string; date: string };
export type ListData = { list: ListInfo; items: Item[] };

/** An error the script itself reported (wrong password, list not found, ...). */
export class ApiError extends Error {}

const str = (v: unknown): string => (v == null ? "" : String(v));
const qty = (v: unknown): number => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 1;
};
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

function toListInfo(raw: Record<string, unknown>): ListInfo {
  return { listId: str(raw["listId"]), title: str(raw["title"]), date: str(raw["date"]) };
}

export async function fetchList(listId: string): Promise<ListData> {
  const data = await get({ listId });
  const list = (data["list"] ?? {}) as Record<string, unknown>;
  return {
    list: toListInfo(list),
    items: arr(data["items"]).map((it) => ({
      itemId: str(it["itemId"]),
      category: str(it["category"]).trim(),
      itemName: str(it["itemName"]),
      note: str(it["note"]),
      neededQty: qty(it["neededQty"]),
      claims: arr(it["claims"]).map((c) => ({
        claimId: str(c["claimId"]),
        name: str(c["name"]),
        qty: qty(c["qty"]),
        note: str(c["note"]),
      })),
    })),
  };
}

export async function fetchAdminLists(adminKey: string): Promise<ListInfo[]> {
  const data = await get({ action: "adminLists", adminKey });
  return arr(data["lists"]).map(toListInfo);
}

export async function createList(adminKey: string, title: string, date: string) {
  const data = await post({ action: "createList", adminKey, title, date });
  return str(data["listId"]);
}

export function addItem(input: {
  listId: string;
  category: string;
  itemName: string;
  note: string;
  neededQty: number;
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
}) {
  return post({ action: "claimItem", ...input });
}

export function unclaimItem(input: { listId: string; itemId: string; claimId: string }) {
  return post({ action: "unclaimItem", ...input });
}

export function deleteItem(input: { adminKey: string; listId: string; itemId: string }) {
  return post({ action: "deleteItem", ...input });
}
