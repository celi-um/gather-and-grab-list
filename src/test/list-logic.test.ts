import { describe, expect, it } from "vitest";

import {
  actionLabel,
  canEditItem,
  canToggleBought,
  isTemp,
  tempId,
  withBought,
  withClaim,
  withItem,
  withItemPatch,
  withoutClaim,
  withoutItem,
  filterLogs,
  formatDate,
  inviteText,
  itemLabel,
  minNeededQty,
  myClaims,
  openLabel,
  openQty,
  progress,
  selfClaimQty,
  shoppingList,
} from "@/lib/list-logic";
import type { Item } from "@/lib/mitbring-api";

const item = (neededQty: number, claimQtys: number[] = []): Item => ({
  itemId: "i",
  category: "",
  itemName: "Baguette",
  note: "",
  neededQty,
  createdBy: "",
  claims: claimQtys.map((qty, n) => ({
    claimId: `c${n}`,
    name: "Anna",
    qty,
    note: "",
    bought: false,
  })),
});

describe("Mitbringlisten-Regeln", () => {
  it("zeigt bei Stückzahl 1 nur den Namen, sonst z. B. 3× Baguette", () => {
    expect(itemLabel(item(1))).toBe("Baguette");
    expect(itemLabel(item(3))).toBe("3× Baguette");
  });

  it("berechnet, wie viele Stück noch offen sind", () => {
    expect(openQty(item(3, [1]))).toBe(2);
    expect(openQty(item(3, [1, 2]))).toBe(0);
    expect(openQty(item(1, [2]))).toBe(0);
  });

  it("nimmt beim direkten Mitbringen standardmäßig die volle Menge", () => {
    expect(selfClaimQty(null, 4)).toBe(4);
    expect(selfClaimQty(2, 4)).toBe(2);
    expect(selfClaimQty(5, 3)).toBe(3);
  });

  it("berechnet den Fortschritt über alle Artikel", () => {
    expect(progress([item(3, [1]), item(1, [1])])).toEqual({ needed: 4, claimed: 2, percent: 50 });
    expect(progress([])).toEqual({ needed: 0, claimed: 0, percent: 0 });
  });

  it("baut den Einladungstext mit Titel, Datum und Link", () => {
    expect(formatDate("2026-12-31")).toBe("31.12.2026");
    const text = inviteText("Silvester", "2026-12-31", "https://x.de/?list=abc");
    expect(text).toContain("„Silvester“ am 31.12.2026");
    expect(text).toContain("https://x.de/?list=abc");
    expect(inviteText("Brunch", "", "u")).not.toContain(" am ");
  });

  it("lässt bei Menge 5 nach 2 + 2 noch 1 offen", () => {
    const salad = item(5, [2, 2]);
    expect(openQty(salad)).toBe(1);
    expect(openLabel(salad)).toBe("Noch 1 von 5 offen");
  });

  it("zählt meine Einträge ohne Rücksicht auf Groß-/Kleinschreibung", () => {
    const items = [item(5, [2, 2]), item(1, [1])];
    expect(myClaims(items, "  aNNa ")).toHaveLength(3);
    expect(myClaims(items, "Justin")).toHaveLength(0);
    expect(myClaims(items, "")).toHaveLength(0);
  });

  it("exportiert meine Einkaufsliste als Checkliste", () => {
    const salad: Item = {
      itemId: "s",
      category: "Salate",
      itemName: "Nudelsalat",
      note: "",
      neededQty: 5,
      createdBy: "",
      claims: [
        { claimId: "a", name: "Natalie", qty: 2, note: "ohne Mayo", bought: false },
        { claimId: "b", name: "Justin", qty: 2, note: "", bought: false },
      ],
    };
    const bread: Item = {
      ...item(1),
      claims: [{ claimId: "c", name: "natalie", qty: 1, note: "", bought: true }],
    };
    expect(shoppingList("Silvester", [salad, bread], "Natalie")).toBe(
      "Einkaufsliste – Silvester\n- [ ] 2x Nudelsalat (Salate) – Notiz: ohne Mayo\n- [x] 1x Baguette",
    );
  });

  it("erlaubt Bearbeiten und Löschen nur Admin oder Ersteller", () => {
    expect(canEditItem({ createdBy: "Natalie" }, "natalie", false)).toBe(true);
    expect(canEditItem({ createdBy: "Natalie" }, "Justin", false)).toBe(false);
    expect(canEditItem({ createdBy: "" }, "", false)).toBe(false);
    expect(canEditItem({ createdBy: "Natalie" }, "", true)).toBe(true);
  });

  it("lässt die benötigte Menge nie unter 1 oder unter das Übernommene sinken", () => {
    expect(minNeededQty(item(5, [2, 2]))).toBe(4);
    expect(minNeededQty(item(3))).toBe(1);
  });

  it("zeigt Änderungen sofort, ohne die übrigen Artikel anzufassen", () => {
    const a = { ...item(3, [1]), itemId: "a" };
    const b = { ...item(1), itemId: "b" };
    const items = [a, b];

    expect(withBought(items, "a", "c0", true)[0]?.claims[0]?.bought).toBe(true);
    expect(withBought(items, "a", "c0", true)[1]).toBe(b);
    expect(withoutClaim(items, "a", "c0")[0]?.claims).toHaveLength(0);
    expect(withoutItem(items, "a").map((i) => i.itemId)).toEqual(["b"]);
    expect(withItemPatch(items, "b", { itemName: "Brezel", neededQty: 2 })[1]).toMatchObject({
      itemName: "Brezel",
      neededQty: 2,
    });

    const claim = { claimId: tempId(), name: "Justin", qty: 2, note: "", bought: false };
    const [claimed] = withClaim(items, "a", claim);
    expect(claimed && openQty(claimed)).toBe(0);
    expect(isTemp(claim.claimId)).toBe(true);
    expect(isTemp("c0")).toBe(false);
    expect(withItem(items, { ...item(1), itemId: tempId() })).toHaveLength(3);
    // The original list is never changed in place.
    expect(a.claims).toHaveLength(1);
  });

  it("erlaubt den Besorgt-Haken nur unter „Meine“ an eigenen, gespeicherten Einträgen", () => {
    const own = { claimId: "c1", name: "Natalie" };
    expect(canToggleBought(own, "natalie", true)).toBe(true);
    expect(canToggleBought(own, "natalie", false)).toBe(false);
    expect(canToggleBought(own, "Justin", true)).toBe(false);
    expect(canToggleBought({ ...own, claimId: tempId() }, "Natalie", true)).toBe(false);
  });

  it("benennt die Aktionen im Verlauf und durchsucht Name und Details", () => {
    expect(actionLabel("claimItem")).toBe("Übernommen");
    expect(actionLabel("toggleBought")).toBe("Besorgt-Status");
    expect(actionLabel("createList")).toBe("Liste erstellt");
    const logs = [
      {
        actorName: "Natalie",
        listTitle: "Silvester",
        action: "claimItem",
        details: "2x Nudelsalat",
      },
      { actorName: "Justin", listTitle: "Silvester", action: "addItem", details: "Baguette" },
    ];
    expect(filterLogs(logs, "natalie")).toHaveLength(1);
    expect(filterLogs(logs, "baguette")).toHaveLength(1);
    expect(filterLogs(logs, "")).toHaveLength(2);
  });
});
