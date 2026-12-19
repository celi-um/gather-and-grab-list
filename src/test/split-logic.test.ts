import { describe, expect, it } from "vitest";

import { inviteText, inviteUrl, maxClaimQty, withClaimPatch } from "@/lib/list-logic";
import type { Expense, Item, ListData, Payment } from "@/lib/mitbring-api";
import {
  balanceOf,
  balances,
  canDeletePayment,
  canEditExpense,
  centsToInput,
  computeSplits,
  formatEuro,
  hasCostsDone,
  headcountOf,
  knownNames,
  linkableClaims,
  linkFor,
  parseEuro,
  paypalUrl,
  paypalUser,
  renamedTo,
  requestFor,
  settleText,
  simplifyDebts,
  withCostsDone,
  withPaypalLink,
  withPaypalRequest,
} from "@/lib/split-logic";

const expense = (paidBy: string, splits: [string, number][], extra: Partial<Expense> = {}) =>
  ({
    expenseId: "e",
    title: "Einkauf",
    amountCents: splits.reduce((a, [, c]) => a + c, 0),
    paidBy,
    splitType: "exact",
    splits: splits.map(([name, amountCents]) => ({ name, amountCents })),
    date: "2026-12-31",
    note: "",
    linkedItemId: "",
    linkedClaimId: "",
    createdBy: paidBy,
    createdAt: "",
    ...extra,
  }) satisfies Expense;

const payment = (fromName: string, toName: string, amountCents: number): Payment => ({
  paymentId: "p",
  fromName,
  toName,
  amountCents,
  method: "Bar",
  paidAt: "2026-12-31",
  note: "",
  createdBy: fromName,
  createdAt: "",
});

describe("PackSplit – Beträge", () => {
  it("liest Euro-Eingaben in Cent, ohne Kommafehler", () => {
    expect(parseEuro("12,50")).toBe(1250);
    expect(parseEuro("12.5")).toBe(1250);
    expect(parseEuro("0,10")).toBe(10);
    expect(parseEuro("1.234,56")).toBe(123456);
    expect(parseEuro("1.000")).toBe(100000);
    expect(parseEuro("€ 7")).toBe(700);
    expect(parseEuro("19,99")).toBe(1999);
    expect(parseEuro("1,999")).toBeNull();
    expect(parseEuro("-5")).toBeNull();
    expect(parseEuro("abc")).toBeNull();
    expect(parseEuro("")).toBeNull();
  });

  it("zeigt Cent als deutschen Euro-Betrag", () => {
    expect(formatEuro(1250)).toBe("12,50 €");
    expect(formatEuro(5)).toBe("0,05 €");
    expect(formatEuro(123456789)).toBe("1.234.567,89 €");
    expect(formatEuro(-700)).toBe("-7,00 €");
    expect(centsToInput(1250)).toBe("12,50");
  });
});

describe("PackSplit – Aufteilung", () => {
  it("teilt gleichmäßig und verteilt Rest-Cent auf die ersten Personen", () => {
    const { splits, error } = computeSplits("equal", 1000, [
      { name: "Anna" },
      { name: "Ben" },
      { name: "Cem" },
    ]);
    expect(error).toBeNull();
    expect(splits.map((s) => s.amountCents)).toEqual([334, 333, 333]);
    expect(splits.reduce((a, s) => a + s.amountCents, 0)).toBe(1000);
  });

  it("teilt nach Anteilen (z. B. 2× für ein Paar) exakt auf den Cent", () => {
    const { splits } = computeSplits("shares", 1001, [
      { name: "Paar", shares: 2 },
      { name: "Ben", shares: 1 },
      { name: "Cem", shares: 1 },
      { name: "Nicht dabei", shares: 0 },
    ]);
    expect(splits.map((s) => [s.name, s.amountCents])).toEqual([
      ["Paar", 501],
      ["Ben", 250],
      ["Cem", 250],
    ]);
  });

  it("speichert exakte Beträge erst, wenn sie genau aufgehen", () => {
    expect(
      computeSplits("exact", 2000, [
        { name: "Anna", amountCents: 1500 },
        { name: "Ben", amountCents: 400 },
      ]).error,
    ).toBe("Noch 1,00 € zu verteilen");
    expect(
      computeSplits("exact", 2000, [
        { name: "Anna", amountCents: 1500 },
        { name: "Ben", amountCents: 600 },
      ]).error,
    ).toBe("1,00 € zu viel verteilt");
    expect(
      computeSplits("exact", 2000, [
        { name: "Anna", amountCents: 1500 },
        { name: "Ben", amountCents: 500 },
      ]).error,
    ).toBeNull();
  });

  it("verlangt Betrag und mindestens eine Person", () => {
    expect(computeSplits("equal", 0, [{ name: "Anna" }]).error).not.toBeNull();
    expect(computeSplits("equal", 500, [{ name: "  " }]).error).not.toBeNull();
  });
});

describe("PackSplit – Salden und Ausgleich", () => {
  it("rechnet Ausgaben minus Zahlungen und bleibt bei null in der Summe", () => {
    const list = balances(
      [
        expense("Anna", [
          ["Anna", 1000],
          ["Ben", 1000],
          ["Cem", 1000],
        ]),
        expense("ben", [
          ["Anna", 300],
          ["Ben", 300],
        ]),
      ],
      [payment("Cem", "Anna", 500)],
    );
    expect(list.reduce((a, b) => a + b.cents, 0)).toBe(0);
    expect(balanceOf(list, "anna")).toBe(2000 - 300 - 500);
    expect(balanceOf(list, "BEN")).toBe(-1000 + 300);
    expect(balanceOf(list, "Cem")).toBe(-1000 + 500);
    expect(balanceOf(list, "Niemand")).toBe(0);
  });

  it("findet wenige Ausgleichszahlungen: größter Schuldner an größten Gläubiger", () => {
    const transfers = simplifyDebts([
      { name: "Anna", cents: 3000 },
      { name: "Ben", cents: 1000 },
      { name: "Cem", cents: -2500 },
      { name: "Dana", cents: -1500 },
    ]);
    expect(transfers).toEqual([
      { from: "Cem", to: "Anna", amountCents: 2500 },
      { from: "Dana", to: "Ben", amountCents: 1000 },
      { from: "Dana", to: "Anna", amountCents: 500 },
    ]);
    expect(simplifyDebts([{ name: "Anna", cents: 0 }])).toEqual([]);
  });

  it("baut PayPal.me-Links mit Betrag und den WhatsApp-Text", () => {
    expect(paypalUser("https://www.paypal.me/AnnaM")).toBe("AnnaM");
    expect(paypalUser("paypal.com/paypalme/annam/5")).toBe("annam");
    expect(paypalUser("@anna")).toBe("anna");
    expect(paypalUser("anna")).toBe("anna");
    expect(paypalUser("https://evil.example/anna")).toBeNull();
    expect(paypalUser("evil.example")).toBeNull();
    expect(paypalUser("paypal.me/an na")).toBeNull();
    expect(paypalUrl("paypal.me/anna", 1250)).toBe("https://paypal.me/anna/12.50EUR");
    expect(paypalUrl("paypal.me/anna", 5)).toBe("https://paypal.me/anna/0.05EUR");

    const text = settleText(
      "Silvester",
      [{ from: "Ben", to: "Anna", amountCents: 1250 }],
      [{ name: "anna", paypalLink: "https://paypal.me/anna" }],
    );
    expect(text).toBe(
      "💸 Ausgleich – Silvester\n• Ben → Anna: 12,50 €\n  PayPal: https://paypal.me/anna/12.50EUR",
    );
    expect(settleText("", [], [])).toContain("Alles ausgeglichen");
  });
});

describe("PackSplit – Rechte und Verknüpfungen", () => {
  it("lässt Gäste nur eigene Ausgaben und Zahlungen ändern, den Admin alle", () => {
    const e = { paidBy: "Ben" };
    expect(canEditExpense(e, "BEN", false)).toBe(true);
    expect(canEditExpense(e, "Anna", false)).toBe(false);
    expect(canEditExpense(e, "", false)).toBe(false);
    expect(canEditExpense(e, "", true)).toBe(true);
    const p = { fromName: "Ben", toName: "Anna" };
    expect(canDeletePayment(p, "anna", false)).toBe(true);
    expect(canDeletePayment(p, "ben", false)).toBe(true);
    expect(canDeletePayment(p, "Cem", false)).toBe(false);
    expect(canDeletePayment(p, "", true)).toBe(true);
  });

  const items: Item[] = [
    {
      itemId: "cola",
      category: "Getränke",
      itemName: "Cola",
      note: "",
      neededQty: 3,
      createdBy: "",
      claims: [
        { claimId: "c1", name: "Anna", qty: 2, note: "", bought: false },
        { claimId: "c2", name: "Ben", qty: 1, note: "", bought: false },
      ],
    },
    {
      itemId: "chips",
      category: "",
      itemName: "Chips",
      note: "",
      neededQty: 1,
      createdBy: "Ben",
      claims: [{ claimId: "c3", name: "anna", qty: 1, note: "", bought: true }],
    },
  ];

  it("bietet bei „Wofür“ nur eigene, noch nicht verknüpfte Artikel an", () => {
    const linked = [
      expense("Anna", [["Anna", 100]], { linkedItemId: "chips", linkedClaimId: "c3" }),
    ];
    expect(linkableClaims(items, linked, "Anna")).toEqual([
      { itemId: "cola", claimId: "c1", label: "2× Cola" },
    ]);
  });

  it("sammelt alle Namen der Liste einmal, ohne Groß-/Kleinschreibung", () => {
    const data: ListData = {
      list: {
        listId: "l",
        title: "",
        date: "",
        mode: "both",
        financeStatus: "open",
        settledAt: "",
        dueDate: "",
      },
      items,
      expenses: [expense("Cem", [["Dana", 100]])],
      payments: [],
      paypalLinks: [],
      members: ["Emil", "ben"],
      renames: [],
      costsDone: ["cem"],
      headcounts: [{ name: "Natalie", count: 2 }],
    };
    expect(headcountOf(data.headcounts, "natalie")).toBe(2);
    expect(headcountOf(data.headcounts, "Ben")).toBe(1);
    expect(hasCostsDone(data, "Cem")).toBe(true);
    expect(hasCostsDone(withCostsDone(data, "CEM", false), "cem")).toBe(false);
    expect(withCostsDone(withCostsDone(data, "Ben", true), "ben", true).costsDone).toEqual([
      "cem",
      "ben",
    ]);
    expect(knownNames(data, "ANNA")).toEqual(["ANNA", "Ben", "Cem", "Dana", "Emil"]);
    expect(withPaypalLink(data, "Ben", "https://paypal.me/ben").paypalLinks).toHaveLength(1);
    const withBen = { ...data, paypalLinks: [{ name: "ben", paypalLink: "x", paypalRequest: "" }] };
    expect(withPaypalLink(withBen, "Ben", "").paypalLinks).toHaveLength(0);

    // A guest's change waits for the admin; the old link keeps working until then.
    const asked = withPaypalRequest(withBen, "Ben", "y");
    expect(asked.paypalLinks).toEqual([{ name: "ben", paypalLink: "x", paypalRequest: "y" }]);
    expect(requestFor(asked.paypalLinks, "BEN")).toBe("y");
    expect(linkFor(asked.paypalLinks, "Ben")).toBe("x");
    expect(requestFor(withPaypalRequest(asked, "Ben", "").paypalLinks, "Ben")).toBe("");
  });

  it("übernimmt eine Umbenennung durch den Admin, aber nicht die eigene Schreibweise", () => {
    const renames = [{ from: "Anna", to: "Anna K." }];
    expect(renamedTo(renames, "anna")).toBe("Anna K.");
    expect(renamedTo(renames, "Anna K.")).toBeNull();
    expect(renamedTo(renames, "Ben")).toBeNull();
    expect(renamedTo([{ from: "anna", to: "Anna" }], "anna")).toBeNull();
  });

  it("baut persönliche und Gruppen-Einladungen", () => {
    expect(inviteUrl("https://x.dev", "ab 1")).toBe("https://x.dev/?list=ab%201");
    expect(inviteUrl("https://x.dev", "ab", " Anna K. ")).toBe(
      "https://x.dev/?list=ab&fuer=Anna%20K.",
    );
    expect(inviteText("Party", "", "u", "Anna")).toMatch(/^Hallo Anna! 🎉/);
    expect(inviteText("Party", "", "u")).toMatch(/^Hallo! 🎉/);
  });

  it("lässt den Admin Mengen nur bis zur benötigten Stückzahl anpassen", () => {
    const [cola] = items;
    expect(cola && maxClaimQty(cola, "c1")).toBe(2);
    expect(cola && maxClaimQty(cola, "c2")).toBe(1);
    const [patched] = withClaimPatch(items, "cola", "c2", { name: "Oma", qty: 1 });
    expect(patched?.claims[1]).toMatchObject({ name: "Oma", qty: 1 });
  });
});
