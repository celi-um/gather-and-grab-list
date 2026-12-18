/**
 * PackIn + PackSplit – Backend (Google Apps Script, an die Tabelle gebunden).
 *
 * Das Admin-Passwort steht NUR in den Skript-Eigenschaften (Projekteinstellungen →
 * Skripteigenschaften → ADMIN_PASSWORD), nie im Code.
 *
 * Tabellenblätter:
 *   Listen_Uebersicht  listId | title | date | sheetName | createdAt | mode | financeStatus | settledAt
 *   <je Liste>         itemId | Kategorie | Artikel | Notiz | Benoetigt | Mitgebracht_Uebersicht | claimsJson | createdBy
 *   Verlauf            timestamp | listId | listTitle | action | actorName | isAdmin | details
 *   Ausgaben           expenseId | listId | title | amountCents | paidBy | splitType | splitsJson | date | note | linkedItemId | linkedClaimId | createdBy | createdAt
 *   Zahlungen          paymentId | listId | fromName | toName | amountCents | method | paidAt | note | createdBy | createdAt
 *   Teilnehmer_Links   listId | name | paypalLink | updatedAt
 *
 * Fehlende Blätter und Spalten legt das Skript selbst an; bestehende Daten bleiben unverändert.
 * Geldbeträge sind immer ganze Cent.
 *
 * @OnlyCurrentDoc
 */

const OVERVIEW_HEADERS = ["listId", "title", "date", "sheetName", "createdAt", "mode", "financeStatus", "settledAt"];
const LOG_HEADERS = ["timestamp", "listId", "listTitle", "action", "actorName", "isAdmin", "details"];
const EXPENSE_HEADERS = ["expenseId", "listId", "title", "amountCents", "paidBy", "splitType", "splitsJson", "date", "note", "linkedItemId", "linkedClaimId", "createdBy", "createdAt"];
const PAYMENT_HEADERS = ["paymentId", "listId", "fromName", "toName", "amountCents", "method", "paidAt", "note", "createdBy", "createdAt"];
const LINK_HEADERS = ["listId", "name", "paypalLink", "updatedAt"];

const LIST_MODES = ["both", "potluck", "splitwise"];
const SPLIT_TYPES = ["equal", "exact", "shares"];
const PAYMENT_METHODS = ["PayPal", "Bar", "Überweisung", "Sonstiges"];
const MAX_CENTS = 10000000; // 100.000 €
const MAX_SHARES = 99;

// ---------------------------------------------------------------------------
// Passwort

function isValidAdminKey(providedKey) {
  if (!providedKey) return false;
  const expectedKey = PropertiesService.getScriptProperties().getProperty("ADMIN_PASSWORD");
  return expectedKey !== null && String(providedKey).trim() === String(expectedKey).trim();
}

// ---------------------------------------------------------------------------
// Tabellenblätter mit Spalten nach Namen

/** Holt (oder erstellt) ein Blatt und sorgt dafür, dass alle Spalten da sind. */
function getSheetWithHeaders(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
  } else {
    const lastCol = Math.max(1, sheet.getLastColumn());
    const existing = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
    const missing = headers.filter((h) => existing.indexOf(h) === -1);
    if (missing.length) {
      const start = existing.filter((h) => h !== "").length === 0 ? 1 : lastCol + 1;
      sheet.getRange(1, start, 1, missing.length).setValues([missing]);
    }
  }
  return { sheet: sheet, col: columnMap(sheet) };
}

/** Nur lesen: ein fehlendes Blatt heißt einfach „keine Einträge“. */
function getSheetIfExists(ss, name) {
  const sheet = ss.getSheetByName(name);
  return sheet ? { sheet: sheet, col: columnMap(sheet) } : null;
}

function columnMap(sheet) {
  const lastCol = Math.max(1, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const col = {};
  headers.forEach((h, i) => {
    if (h !== "" && col[String(h)] === undefined) col[String(h)] = i + 1;
  });
  return col;
}

/** Alle Zeilen als Objekte (Spaltenname → Wert), mit _row = Zeilennummer. */
function readRecords(sheet) {
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0].map(String);
  const out = [];
  for (let i = 1; i < values.length; i++) {
    const rec = { _row: i + 1 };
    headers.forEach((h, j) => {
      if (h) rec[h] = values[i][j];
    });
    out.push(rec);
  }
  return out;
}

function appendRecord(sheet, col, record) {
  const width = Math.max.apply(null, Object.keys(col).map((k) => col[k]));
  const row = new Array(width).fill("");
  Object.keys(record).forEach((key) => {
    if (col[key]) row[col[key] - 1] = record[key];
  });
  sheet.appendRow(row);
}

function updateRecord(sheet, col, rowIndex, fields) {
  Object.keys(fields).forEach((key) => {
    if (col[key]) sheet.getRange(rowIndex, col[key]).setValue(fields[key]);
  });
}

function getOverviewSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const o = getSheetWithHeaders(ss, "Listen_Uebersicht", OVERVIEW_HEADERS);
  return { ss: ss, overview: o.sheet, ocol: o.col };
}

function getLogSheet(ss) {
  return getSheetWithHeaders(ss, "Verlauf", LOG_HEADERS).sheet;
}

function appendLog(ss, { listId = "", listTitle = "", action = "", actorName = "", isAdmin = false, details = "" }) {
  const logSheet = getLogSheet(ss);
  logSheet.appendRow([
    new Date().toISOString(),
    String(listId || ""),
    String(listTitle || ""),
    String(action || ""),
    String(actorName || (isAdmin ? "Admin" : "Gast")),
    Boolean(isAdmin),
    String(details || "")
  ]);
}

function getUniqueSheetName(ss, rawTitle) {
  let baseName = String(rawTitle || "Liste").replace(/[\\\/\?\*\[\]:]/g, "").trim().slice(0, 25);
  if (!baseName) baseName = "Liste";
  let name = baseName;
  let counter = 2;
  while (ss.getSheetByName(name)) {
    name = baseName + " (" + counter + ")";
    counter++;
  }
  return name;
}

// ---------------------------------------------------------------------------
// Kleine Helfer

function cleanName(v) {
  return String(v == null ? "" : v).trim().slice(0, 60);
}

/** Namen gleich ohne Rücksicht auf Groß-/Kleinschreibung; ein leerer Name passt zu niemandem. */
function sameName(a, b) {
  const x = cleanName(a).toLowerCase();
  return x !== "" && x === cleanName(b).toLowerCase();
}

function cleanText(v, max) {
  return String(v == null ? "" : v).trim().slice(0, max);
}

/** Ganze Cent zwischen 1 und MAX_CENTS, sonst 0. */
function toCents(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > MAX_CENTS) return 0;
  return n;
}

function euro(cents) {
  const c = Math.abs(Number(cents) || 0);
  const whole = String(Math.floor(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return (cents < 0 ? "-" : "") + whole + "," + String(c % 100).padStart(2, "0") + " €";
}

/** Datumszellen kommen als Date zurück: immer als "yyyy-MM-dd" ausgeben. */
function dateStr(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), "yyyy-MM-dd");
  return String(v == null ? "" : v);
}

function isoStr(v) {
  if (v instanceof Date) return v.toISOString();
  return String(v == null ? "" : v);
}

function cleanDate(v) {
  const s = String(v == null ? "" : v).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
}

function parseJson(v, fallback) {
  try {
    const parsed = JSON.parse(String(v || ""));
    return parsed == null ? fallback : parsed;
  } catch (e) {
    return fallback;
  }
}

/**
 * "paypal.me/anna", "https://www.paypal.com/paypalme/anna", "@anna", "anna" → "anna".
 * Andere Seiten oder Namen, die PayPal nicht erlaubt (Buchstaben/Ziffern, max. 20) → null.
 */
function paypalUser(raw) {
  let s = String(raw || "").trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "");
  const prefix = /^(paypal\.me\/|paypal\.com\/paypalme\/)/i.exec(s);
  if (prefix) s = s.slice(prefix[0].length);
  else if (s.indexOf("/") !== -1 || s.indexOf(".") !== -1) return null;
  const user = s.replace(/^@/, "").split(/[\/?#]/)[0];
  return /^[A-Za-z0-9]{1,20}$/.test(user) ? user : null;
}

// ---------------------------------------------------------------------------
// Aufteilung einer Ausgabe (gleiche Regeln wie src/lib/split-logic.ts)

/**
 * Verteilt totalCents nach Gewichten. Erst bekommt jede Person ihren abgerundeten
 * Anteil, dann gehen die restlichen Cent an die größten Nachkommareste, bei
 * Gleichstand an die weiter oben Stehenden.
 */
function distributeCents(totalCents, entries) {
  const sum = entries.reduce((a, e) => a + e.weight, 0);
  const rows = entries.map((e, i) => ({
    name: e.name,
    weight: e.weight,
    cents: Math.floor((totalCents * e.weight) / sum),
    rest: (totalCents * e.weight) % sum,
    i: i
  }));
  let left = totalCents - rows.reduce((a, r) => a + r.cents, 0);
  const order = rows.slice().sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let k = 0; k < left; k++) order[k].cents += 1;
  return rows;
}

/** Prüft die Aufteilung und rechnet sie in Cent nach. Wirft einen Fehler mit deutschem Text. */
function computeSplits(totalCents, splitType, rawSplits) {
  if (SPLIT_TYPES.indexOf(splitType) === -1) throw new Error("Unbekannte Aufteilung.");
  if (!Array.isArray(rawSplits) || rawSplits.length === 0) throw new Error("Bitte mindestens eine Person auswählen.");

  const seen = {};
  const entries = [];
  rawSplits.forEach((s) => {
    const name = cleanName(s && s.name);
    if (!name) return;
    const key = name.toLowerCase();
    if (seen[key]) throw new Error("Jede Person darf nur einmal vorkommen.");
    seen[key] = true;
    entries.push({ name: name, raw: s });
  });
  if (!entries.length) throw new Error("Bitte mindestens eine Person auswählen.");

  if (splitType === "equal") {
    return distributeCents(totalCents, entries.map((e) => ({ name: e.name, weight: 1 })))
      .map((r) => ({ name: r.name, amountCents: r.cents }));
  }

  if (splitType === "shares") {
    const weighted = entries
      .map((e) => ({ name: e.name, weight: Number(e.raw.shares) }))
      .filter((e) => Number.isInteger(e.weight) && e.weight > 0 && e.weight <= MAX_SHARES);
    if (!weighted.length) throw new Error("Bitte mindestens einer Person einen Anteil geben.");
    return distributeCents(totalCents, weighted)
      .map((r) => ({ name: r.name, shares: r.weight, amountCents: r.cents }));
  }

  // exact
  const exact = [];
  entries.forEach((e) => {
    const n = Number(e.raw.amountCents);
    if (!Number.isInteger(n) || n < 0 || n > MAX_CENTS) throw new Error("Ungültiger Betrag bei " + e.name + ".");
    if (n > 0) exact.push({ name: e.name, amountCents: n });
  });
  const sum = exact.reduce((a, e) => a + e.amountCents, 0);
  if (!exact.length || sum !== totalCents) {
    throw new Error("Die Einzelbeträge (" + euro(sum) + ") müssen genau " + euro(totalCents) + " ergeben.");
  }
  return exact;
}

// ---------------------------------------------------------------------------
// Listen

function findListById(overview, ocol, listId) {
  const data = overview.getDataRange().getValues();
  const at = (row, name) => (ocol[name] ? row[ocol[name] - 1] : "");
  for (let i = 1; i < data.length; i++) {
    if (String(at(data[i], "listId")) === String(listId)) {
      const mode = String(at(data[i], "mode") || "");
      return {
        rowIndex: i + 1,
        listId: at(data[i], "listId"),
        title: at(data[i], "title"),
        date: at(data[i], "date"),
        sheetName: at(data[i], "sheetName"),
        createdAt: at(data[i], "createdAt"),
        mode: LIST_MODES.indexOf(mode) === -1 ? "both" : mode,
        financeStatus: String(at(data[i], "financeStatus")) === "settled" ? "settled" : "open",
        settledAt: isoStr(at(data[i], "settledAt"))
      };
    }
  }
  return null;
}

function listJson(info) {
  return {
    listId: info.listId,
    title: info.title,
    date: info.date,
    mode: info.mode,
    financeStatus: info.financeStatus,
    settledAt: info.settledAt
  };
}

function readFinance(ss, listId) {
  const id = String(listId);
  const exp = getSheetIfExists(ss, "Ausgaben");
  const pay = getSheetIfExists(ss, "Zahlungen");
  const links = getSheetIfExists(ss, "Teilnehmer_Links");

  const expenses = exp ? readRecords(exp.sheet).filter((r) => String(r.listId) === id).map((r) => ({
    expenseId: String(r.expenseId || ""),
    title: String(r.title || ""),
    amountCents: Number(r.amountCents) || 0,
    paidBy: String(r.paidBy || ""),
    splitType: String(r.splitType || "equal"),
    splits: parseJson(r.splitsJson, []),
    date: dateStr(r.date),
    note: String(r.note || ""),
    linkedItemId: String(r.linkedItemId || ""),
    linkedClaimId: String(r.linkedClaimId || ""),
    createdBy: String(r.createdBy || ""),
    createdAt: isoStr(r.createdAt)
  })) : [];

  const payments = pay ? readRecords(pay.sheet).filter((r) => String(r.listId) === id).map((r) => ({
    paymentId: String(r.paymentId || ""),
    fromName: String(r.fromName || ""),
    toName: String(r.toName || ""),
    amountCents: Number(r.amountCents) || 0,
    method: String(r.method || "Sonstiges"),
    paidAt: dateStr(r.paidAt),
    note: String(r.note || ""),
    createdBy: String(r.createdBy || ""),
    createdAt: isoStr(r.createdAt)
  })) : [];

  const paypalLinks = links ? readRecords(links.sheet)
    .filter((r) => String(r.listId) === id && String(r.paypalLink || "") !== "")
    .map((r) => ({ name: String(r.name || ""), paypalLink: String(r.paypalLink || "") })) : [];

  return { expenses: expenses, payments: payments, paypalLinks: paypalLinks };
}

function findRecord(sheet, idColumn, id, listId) {
  return readRecords(sheet).find((r) => String(r[idColumn]) === String(id) && String(r.listId) === String(listId)) || null;
}

// ---------------------------------------------------------------------------
// GET

function doGet(e) {
  const { ss, overview, ocol } = getOverviewSheet();
  const action = (e && e.parameter && e.parameter.action) || "getList";

  // Admin-Passwort beim Login serverseitig prüfen
  if (action === "verifyAdmin") {
    if (!isValidAdminKey(e.parameter.adminKey)) {
      return jsonResponse({ error: "Falsches Admin-Passwort" });
    }
    return jsonResponse({ success: true });
  }

  if (action === "adminLists") {
    if (!isValidAdminKey(e.parameter.adminKey)) {
      return jsonResponse({ error: "Falsches Admin-Passwort" });
    }
    const data = overview.getDataRange().getValues();
    const lists = [];
    for (let i = 1; i < data.length; i++) {
      const info = findListById(overview, ocol, data[i][ocol.listId - 1]);
      if (!info) continue;
      const json = listJson(info);
      json.sheetName = info.sheetName;
      json.createdAt = info.createdAt;
      lists.push(json);
    }
    return jsonResponse({ lists: lists });
  }

  // Änderungsverlauf für Admin laden
  if (action === "getActivityLog") {
    if (!isValidAdminKey(e.parameter.adminKey)) {
      return jsonResponse({ error: "Falsches Admin-Passwort" });
    }
    const logSheet = getLogSheet(ss);
    const data = logSheet.getDataRange().getValues();
    const filterListId = e.parameter.listId ? String(e.parameter.listId).trim() : "";
    const logs = [];

    for (let i = 1; i < data.length; i++) {
      const [timestamp, listId, listTitle, logAction, actorName, isAdmin, details] = data[i];
      if (filterListId && String(listId) !== filterListId) continue;
      logs.push({
        timestamp: timestamp,
        listId: String(listId || ""),
        listTitle: String(listTitle || ""),
        action: String(logAction || ""),
        actorName: String(actorName || ""),
        isAdmin: Boolean(isAdmin),
        details: String(details || "")
      });
    }

    logs.reverse(); // Neueste Einträge zuerst
    return jsonResponse({ logs: logs });
  }

  const listId = e.parameter.listId;
  if (!listId) {
    return jsonResponse({ status: "ok", message: "API aktiv" });
  }

  const listInfo = findListById(overview, ocol, listId);
  if (!listInfo) {
    return jsonResponse({ error: "Liste nicht gefunden" });
  }

  const listSheet = ss.getSheetByName(listInfo.sheetName);
  if (!listSheet) {
    return jsonResponse({ error: "Tabellenblatt nicht gefunden" });
  }

  const itemsData = listSheet.getDataRange().getValues();
  const items = [];
  for (let i = 1; i < itemsData.length; i++) {
    items.push({
      itemId: itemsData[i][0],
      category: itemsData[i][1] || "Allgemein",
      itemName: itemsData[i][2],
      note: itemsData[i][3] || "",
      neededQty: Number(itemsData[i][4]) || 1,
      claims: parseJson(itemsData[i][6], []),
      createdBy: itemsData[i][7] || ""
    });
  }

  const finance = readFinance(ss, listInfo.listId);
  return jsonResponse({
    list: listJson(listInfo),
    items: items,
    expenses: finance.expenses,
    payments: finance.payments,
    paypalLinks: finance.paypalLinks
  });
}

// ---------------------------------------------------------------------------
// POST

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {
    const { ss, overview, ocol } = getOverviewSheet();
    const body = JSON.parse(e.postData.contents);
    const action = body.action;
    const isAdmin = isValidAdminKey(body.adminKey);

    if (action === "createList") {
      if (!isAdmin) {
        return jsonResponse({ error: "Falsches Admin-Passwort" });
      }
      const mode = LIST_MODES.indexOf(body.mode) === -1 ? "both" : body.mode;
      const listId = Utilities.getUuid().slice(0, 8);
      const sheetName = getUniqueSheetName(ss, body.title);

      const newSheet = ss.insertSheet(sheetName);
      newSheet.appendRow(["itemId", "Kategorie", "Artikel", "Notiz", "Benoetigt", "Mitgebracht_Uebersicht", "claimsJson", "createdBy"]);

      appendRecord(overview, ocol, {
        listId: listId,
        title: body.title,
        date: body.date || "",
        sheetName: sheetName,
        createdAt: new Date().toISOString(),
        mode: mode,
        financeStatus: "open",
        settledAt: ""
      });

      appendLog(ss, {
        listId: listId,
        listTitle: body.title,
        action: "Liste erstellt",
        actorName: String(body.actorName || "Admin").trim(),
        isAdmin: true,
        details: body.title + (body.date ? " (" + body.date + ")" : "") + " · " + modeLabel(mode)
      });

      return jsonResponse({ success: true, listId: listId, sheetName: sheetName });
    }

    const listInfo = findListById(overview, ocol, body.listId);
    if (!listInfo) {
      return jsonResponse({ error: "Liste nicht gefunden" });
    }
    const listSheet = ss.getSheetByName(listInfo.sheetName);
    const log = (logAction, actorName, details) => appendLog(ss, {
      listId: listInfo.listId,
      listTitle: listInfo.title,
      action: logAction,
      actorName: actorName || (isAdmin ? "Admin" : "Gast"),
      isAdmin: isAdmin,
      details: details
    });

    if (action === "addItem") {
      const itemId = Utilities.getUuid().slice(0, 8);
      const needed = Math.max(1, Number(body.neededQty) || 1);
      const category = body.category || "Allgemein";
      const createdBy = String(body.createdBy || body.actorName || "").trim();

      listSheet.appendRow([
        itemId,
        category,
        body.itemName,
        body.note || "",
        needed,
        "Offen (" + needed + ")",
        "[]",
        createdBy
      ]);

      log("Hinzugefügt", createdBy || "Gast", body.itemName + " (" + needed + "x, " + category + ")");
      return jsonResponse({ success: true, itemId: itemId });
    }

    // Artikel bearbeiten (Admin oder Ersteller)
    if (action === "updateItem") {
      const rawActor = String(body.actorName || "").trim();
      const actorLower = rawActor.toLowerCase();
      const data = listSheet.getDataRange().getValues();

      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]) === String(body.itemId)) {
          const creatorLower = String(data[i][7] || "").trim().toLowerCase();
          if (!isAdmin && (!actorLower || !creatorLower || actorLower !== creatorLower)) {
            return jsonResponse({ error: "Nur der Ersteller oder Admin darf diesen Artikel bearbeiten." });
          }

          const claims = parseJson(data[i][6], []);
          const alreadyClaimed = claims.reduce((sum, c) => sum + Number(c.qty), 0);
          const requestedNeeded = Number(body.neededQty);

          if (!requestedNeeded || requestedNeeded < 1) {
            return jsonResponse({ error: "Die Stückzahl muss mindestens 1 betragen." });
          }
          if (requestedNeeded < alreadyClaimed) {
            return jsonResponse({
              error: "Stückzahl kann nicht kleiner als die bereits übernommene Menge (" + alreadyClaimed + ") sein."
            });
          }

          const newCategory = body.category !== undefined ? body.category : (data[i][1] || "Allgemein");
          const newName = body.itemName !== undefined ? body.itemName : data[i][2];
          const newNote = body.note !== undefined ? body.note : (data[i][3] || "");

          listSheet.getRange(i + 1, 2).setValue(newCategory);
          listSheet.getRange(i + 1, 3).setValue(newName);
          listSheet.getRange(i + 1, 4).setValue(newNote);
          listSheet.getRange(i + 1, 5).setValue(requestedNeeded);
          updateRowClaims(listSheet, i + 1, requestedNeeded, claims);

          log("Bearbeitet", rawActor || (isAdmin ? "Admin" : "Unbekannt"), newName + " (" + requestedNeeded + "x, " + newCategory + ")");
          return jsonResponse({ success: true });
        }
      }
      return jsonResponse({ error: "Artikel nicht gefunden" });
    }

    if (action === "claimItem") {
      const data = listSheet.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]) === String(body.itemId)) {
          const itemName = data[i][2];
          const needed = Number(data[i][4]) || 1;
          const claims = parseJson(data[i][6], []);
          const alreadyClaimed = claims.reduce((sum, c) => sum + Number(c.qty), 0);
          const addQty = Number(body.qty) || 1;

          if (alreadyClaimed + addQty > needed) {
            return jsonResponse({ error: "Menge bereits vergeben oder überschritten." });
          }

          const claimId = Utilities.getUuid().slice(0, 6);
          claims.push({ claimId: claimId, name: body.name, qty: addQty, note: body.note || "", bought: false });

          updateRowClaims(listSheet, i + 1, needed, claims);

          log("Übernommen", String(body.actorName || body.name || "Gast").trim(), itemName + ": " + addQty + "x von " + body.name);
          return jsonResponse({ success: true, claimId: claimId });
        }
      }
      return jsonResponse({ error: "Artikel nicht gefunden" });
    }

    if (action === "toggleBought") {
      const data = listSheet.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]) === String(body.itemId)) {
          const itemName = data[i][2];
          const needed = Number(data[i][4]) || 1;
          const claims = parseJson(data[i][6], []);
          for (let j = 0; j < claims.length; j++) {
            if (String(claims[j].claimId) === String(body.claimId)) {
              claims[j].bought = Boolean(body.bought);
              updateRowClaims(listSheet, i + 1, needed, claims);

              log("Besorgt-Status", String(body.actorName || claims[j].name || "Gast").trim(),
                itemName + " (" + claims[j].name + "): " + (claims[j].bought ? "besorgt" : "wieder offen"));
              return jsonResponse({ success: true, bought: claims[j].bought });
            }
          }
          return jsonResponse({ error: "Eintrag nicht gefunden" });
        }
      }
      return jsonResponse({ error: "Artikel nicht gefunden" });
    }

    if (action === "unclaimItem") {
      const data = listSheet.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]) === String(body.itemId)) {
          const itemName = data[i][2];
          const needed = Number(data[i][4]) || 1;
          let claims = parseJson(data[i][6], []);
          const targetClaim = claims.find(c => String(c.claimId) === String(body.claimId));
          claims = claims.filter(c => String(c.claimId) !== String(body.claimId));

          updateRowClaims(listSheet, i + 1, needed, claims);

          log("Ausgetragen", String(body.actorName || (targetClaim && targetClaim.name) || "Gast").trim(),
            itemName + (targetClaim ? " (" + targetClaim.name + ", " + targetClaim.qty + "x)" : ""));
          return jsonResponse({ success: true });
        }
      }
      return jsonResponse({ error: "Eintrag nicht gefunden" });
    }

    // Eintrag anpassen: nur Admin (z. B. für Gäste ohne App oder bei Tippfehlern)
    if (action === "updateClaim") {
      if (!isAdmin) return jsonResponse({ error: "Nur der Admin darf Einträge anderer anpassen." });
      const data = listSheet.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]) !== String(body.itemId)) continue;
        const itemName = data[i][2];
        const needed = Number(data[i][4]) || 1;
        const claims = parseJson(data[i][6], []);
        const claim = claims.find((c) => String(c.claimId) === String(body.claimId));
        if (!claim) return jsonResponse({ error: "Eintrag nicht gefunden" });

        const newName = body.name !== undefined ? cleanName(body.name) : claim.name;
        const newQty = body.qty !== undefined ? Number(body.qty) : Number(claim.qty);
        if (!newName) return jsonResponse({ error: "Bitte einen Namen angeben." });
        if (!Number.isInteger(newQty) || newQty < 1) return jsonResponse({ error: "Die Menge muss mindestens 1 sein." });
        const others = claims.reduce((sum, c) => sum + (c === claim ? 0 : Number(c.qty)), 0);
        if (others + newQty > needed) {
          return jsonResponse({ error: "Höchstens " + (needed - others) + " Stück möglich – sonst wären mehr vergeben als benötigt." });
        }

        const before = claim.name + " " + claim.qty + "x";
        claim.name = newName;
        claim.qty = newQty;
        if (body.note !== undefined) claim.note = cleanText(body.note, 120);
        updateRowClaims(listSheet, i + 1, needed, claims);

        log("Eintrag angepasst", cleanName(body.actorName) || "Admin", itemName + ": " + before + " → " + newName + " " + newQty + "x");
        return jsonResponse({ success: true });
      }
      return jsonResponse({ error: "Artikel nicht gefunden" });
    }

    // Artikel löschen (Admin oder Ersteller des eigenen Artikels)
    if (action === "deleteItem") {
      const rawActor = String(body.actorName || "").trim();
      const actorLower = rawActor.toLowerCase();
      const data = listSheet.getDataRange().getValues();

      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]) === String(body.itemId)) {
          const itemName = data[i][2];
          const creatorLower = String(data[i][7] || "").trim().toLowerCase();
          if (!isAdmin && (!actorLower || !creatorLower || actorLower !== creatorLower)) {
            return jsonResponse({ error: "Nur der Ersteller oder Admin darf diesen Artikel löschen." });
          }

          listSheet.deleteRow(i + 1);

          log("Gelöscht", rawActor || (isAdmin ? "Admin" : "Unbekannt"), String(itemName || ""));
          return jsonResponse({ success: true });
        }
      }
      return jsonResponse({ error: "Artikel nicht gefunden" });
    }

    // ----- PackSplit -------------------------------------------------------

    const actor = cleanName(body.actorName);

    if (action === "updateListMode") {
      if (!isAdmin) return jsonResponse({ error: "Falsches Admin-Passwort" });
      if (LIST_MODES.indexOf(body.mode) === -1) return jsonResponse({ error: "Unbekannter Modus." });
      updateRecord(overview, ocol, listInfo.rowIndex, { mode: body.mode });
      log("Modus geändert", actor || "Admin", modeLabel(listInfo.mode) + " → " + modeLabel(body.mode));
      return jsonResponse({ success: true, mode: body.mode });
    }

    if (action === "settleUp") {
      if (body.reopen) {
        if (!isAdmin) return jsonResponse({ error: "Nur der Admin kann PackSplit wieder öffnen." });
        updateRecord(overview, ocol, listInfo.rowIndex, { financeStatus: "open", settledAt: "" });
        log("PackSplit wieder geöffnet", actor || "Admin", "");
        return jsonResponse({ success: true, financeStatus: "open" });
      }
      if (!actor && !isAdmin) return jsonResponse({ error: "Bitte gib zuerst deinen Namen ein." });
      if (listInfo.financeStatus === "settled") return jsonResponse({ success: true, financeStatus: "settled", settledAt: listInfo.settledAt });
      const settledAt = new Date().toISOString();
      updateRecord(overview, ocol, listInfo.rowIndex, { financeStatus: "settled", settledAt: settledAt });
      log("Abgerechnet", actor, "Alle Ausgaben sind drin");
      return jsonResponse({ success: true, financeStatus: "settled", settledAt: settledAt });
    }

    if (action === "addExpense" || action === "updateExpense") {
      if (listInfo.financeStatus === "settled") {
        return jsonResponse({ error: "PackSplit ist schon abgerechnet. Der Admin kann es wieder öffnen." });
      }
      const exp = getSheetWithHeaders(ss, "Ausgaben", EXPENSE_HEADERS);
      const title = cleanText(body.title, 80);
      const paidBy = cleanName(body.paidBy);
      const amountCents = toCents(body.amountCents);
      const splitType = String(body.splitType || "");
      if (!title) return jsonResponse({ error: "Bitte beschreibe die Ausgabe." });
      if (!paidBy) return jsonResponse({ error: "Bitte angeben, wer bezahlt hat." });
      // Gäste tragen nur ein, was sie selbst bezahlt haben; für andere nur der Admin.
      if (!isAdmin && !sameName(paidBy, actor)) {
        return jsonResponse({ error: "Du kannst nur Ausgaben eintragen, die du selbst bezahlt hast." });
      }
      if (!amountCents) return jsonResponse({ error: "Bitte einen Betrag über 0 € eingeben." });

      let splits;
      try {
        splits = computeSplits(amountCents, splitType, body.splits);
      } catch (err) {
        return jsonResponse({ error: err.message });
      }

      const fields = {
        title: title,
        amountCents: amountCents,
        paidBy: paidBy,
        splitType: splitType,
        splitsJson: JSON.stringify(splits),
        date: cleanDate(body.date),
        note: cleanText(body.note, 200)
      };

      if (action === "updateExpense") {
        const rec = findRecord(exp.sheet, "expenseId", body.expenseId, listInfo.listId);
        if (!rec) return jsonResponse({ error: "Ausgabe nicht gefunden" });
        if (!isAdmin && !sameName(rec.paidBy, actor)) {
          return jsonResponse({ error: "Du kannst nur deine eigenen Ausgaben ändern." });
        }
        updateRecord(exp.sheet, exp.col, rec._row, fields);
        log("Ausgabe geändert", actor, title + ": " + euro(amountCents) + " von " + paidBy);
        return jsonResponse({ success: true, splits: splits });
      }

      // Verknüpfung mit einem Listenartikel: der Eintrag wird als besorgt abgehakt.
      let linkedItemId = cleanText(body.linkedItemId, 40);
      let linkedClaimId = cleanText(body.linkedClaimId, 40);
      let linkedName = "";
      if (linkedItemId && listSheet) {
        const data = listSheet.getDataRange().getValues();
        let found = false;
        for (let i = 1; i < data.length && !found; i++) {
          if (String(data[i][0]) !== String(linkedItemId)) continue;
          const needed = Number(data[i][4]) || 1;
          const claims = parseJson(data[i][6], []);
          const claim = claims.find((c) => String(c.claimId) === String(linkedClaimId));
          if (claim) {
            found = true;
            linkedName = String(data[i][2] || "");
            if (!claim.bought && (isAdmin || sameName(claim.name, paidBy) || sameName(claim.name, actor))) {
              claim.bought = true;
              updateRowClaims(listSheet, i + 1, needed, claims);
            }
          }
        }
        if (!found) {
          linkedItemId = "";
          linkedClaimId = "";
        }
      } else {
        linkedItemId = "";
        linkedClaimId = "";
      }

      const expenseId = Utilities.getUuid().slice(0, 8);
      fields.expenseId = expenseId;
      fields.listId = String(listInfo.listId);
      fields.linkedItemId = linkedItemId;
      fields.linkedClaimId = linkedClaimId;
      fields.createdBy = actor || paidBy;
      fields.createdAt = new Date().toISOString();
      appendRecord(exp.sheet, exp.col, fields);

      log("Ausgabe eingetragen", actor || paidBy,
        title + ": " + euro(amountCents) + " von " + paidBy + (linkedName ? " (Listenartikel: " + linkedName + ")" : ""));
      return jsonResponse({ success: true, expenseId: expenseId, splits: splits });
    }

    if (action === "deleteExpense") {
      if (listInfo.financeStatus === "settled") {
        return jsonResponse({ error: "PackSplit ist schon abgerechnet. Der Admin kann es wieder öffnen." });
      }
      const exp = getSheetIfExists(ss, "Ausgaben");
      const rec = exp && findRecord(exp.sheet, "expenseId", body.expenseId, listInfo.listId);
      if (!rec) return jsonResponse({ error: "Ausgabe nicht gefunden" });
      if (!isAdmin && !sameName(rec.paidBy, actor)) {
        return jsonResponse({ error: "Du kannst nur deine eigenen Ausgaben löschen." });
      }
      exp.sheet.deleteRow(rec._row);
      log("Ausgabe gelöscht", actor, String(rec.title || "") + ": " + euro(Number(rec.amountCents) || 0));
      return jsonResponse({ success: true });
    }

    if (action === "addPayment") {
      const pay = getSheetWithHeaders(ss, "Zahlungen", PAYMENT_HEADERS);
      const fromName = cleanName(body.fromName);
      const toName = cleanName(body.toName);
      const amountCents = toCents(body.amountCents);
      const method = PAYMENT_METHODS.indexOf(body.method) === -1 ? "Sonstiges" : body.method;
      if (!fromName || !toName) return jsonResponse({ error: "Bitte angeben, wer an wen gezahlt hat." });
      if (sameName(fromName, toName)) return jsonResponse({ error: "Zahler und Empfänger müssen verschiedene Personen sein." });
      // Gäste nur für sich selbst: gezahlt oder bekommen. Für andere nur der Admin.
      if (!isAdmin && !sameName(fromName, actor) && !sameName(toName, actor)) {
        return jsonResponse({ error: "Du kannst nur Zahlungen eintragen, an denen du selbst beteiligt bist." });
      }
      if (!amountCents) return jsonResponse({ error: "Bitte einen Betrag über 0 € eingeben." });

      const paymentId = Utilities.getUuid().slice(0, 8);
      appendRecord(pay.sheet, pay.col, {
        paymentId: paymentId,
        listId: String(listInfo.listId),
        fromName: fromName,
        toName: toName,
        amountCents: amountCents,
        method: method,
        paidAt: cleanDate(body.paidAt),
        note: cleanText(body.note, 200),
        createdBy: actor || fromName,
        createdAt: new Date().toISOString()
      });
      log("Zahlung eingetragen", actor || fromName, fromName + " → " + toName + ": " + euro(amountCents) + " (" + method + ")");
      return jsonResponse({ success: true, paymentId: paymentId });
    }

    if (action === "deletePayment") {
      const pay = getSheetIfExists(ss, "Zahlungen");
      const rec = pay && findRecord(pay.sheet, "paymentId", body.paymentId, listInfo.listId);
      if (!rec) return jsonResponse({ error: "Zahlung nicht gefunden" });
      if (!isAdmin && !sameName(rec.fromName, actor) && !sameName(rec.toName, actor)) {
        return jsonResponse({ error: "Du kannst nur Zahlungen löschen, an denen du selbst beteiligt bist." });
      }
      pay.sheet.deleteRow(rec._row);
      log("Zahlung gelöscht", actor, rec.fromName + " → " + rec.toName + ": " + euro(Number(rec.amountCents) || 0));
      return jsonResponse({ success: true });
    }

    if (action === "savePaypalLink") {
      const links = getSheetWithHeaders(ss, "Teilnehmer_Links", LINK_HEADERS);
      const name = cleanName(body.name);
      if (!name) return jsonResponse({ error: "Bitte gib deinen Namen ein." });
      // Nur für sich selbst: so kann niemand fremde Zahlungen auf sein Konto umleiten.
      if (!isAdmin && !sameName(name, actor)) {
        return jsonResponse({ error: "Du kannst nur deinen eigenen PayPal-Link speichern." });
      }
      const raw = String(body.paypalLink || "").trim();
      const user = raw ? paypalUser(raw) : "";
      if (raw && !user) return jsonResponse({ error: "Das sieht nicht wie ein PayPal.me-Link aus (z. B. paypal.me/deinname)." });
      const link = user ? "https://paypal.me/" + user : "";

      const rec = readRecords(links.sheet).find((r) => String(r.listId) === String(listInfo.listId) && sameName(r.name, name));
      const old = rec ? String(rec.paypalLink || "") : "";
      if (rec) updateRecord(links.sheet, links.col, rec._row, { name: name, paypalLink: link, updatedAt: new Date().toISOString() });
      else if (link) appendRecord(links.sheet, links.col, { listId: String(listInfo.listId), name: name, paypalLink: link, updatedAt: new Date().toISOString() });

      log("PayPal-Link gespeichert", actor || name, name + ": " + (link || "entfernt") + (old && old !== link ? " (vorher " + old + ")" : ""));
      return jsonResponse({ success: true, paypalLink: link });
    }

    return jsonResponse({ error: "Unbekannte Aktion" });
  } finally {
    lock.releaseLock();
  }
}

function modeLabel(mode) {
  if (mode === "potluck") return "Nur Mitbringliste";
  if (mode === "splitwise") return "Nur PackSplit";
  return "Mitbringliste + PackSplit";
}

function updateRowClaims(sheet, rowIndex, needed, claims) {
  const summary = claims.length === 0
    ? "Offen (" + needed + ")"
    : claims.map(c => c.name + (c.qty > 1 ? " (" + c.qty + "x)" : "") + (c.bought ? " ✓" : "")).join(", ");
  sheet.getRange(rowIndex, 6).setValue(summary);
  sheet.getRange(rowIndex, 7).setValue(JSON.stringify(claims));
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
