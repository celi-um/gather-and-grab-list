import { describe, expect, it } from "vitest";

import {
  formatDate,
  inviteText,
  itemLabel,
  openQty,
  progress,
  selfClaimQty,
} from "@/lib/list-logic";
import type { Item } from "@/lib/mitbring-api";

const item = (neededQty: number, claimQtys: number[] = []): Item => ({
  itemId: "i",
  category: "",
  itemName: "Baguette",
  note: "",
  neededQty,
  claims: claimQtys.map((qty, n) => ({ claimId: `c${n}`, name: "Anna", qty, note: "" })),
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
});
