import { useState, type FormEvent } from "react";

import { QtyStepper } from "@/components/mitbring/QtyStepper";
import { fieldClass } from "@/components/mitbring/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { claimedQty, minNeededQty } from "@/lib/list-logic";
import type { Item } from "@/lib/mitbring-api";

export type ItemPatch = Pick<Item, "category" | "itemName" | "note" | "neededQty">;

type Props = {
  item: Item;
  /** Called with the new values; the list saves them and shows them at once. */
  onSubmit: (patch: ItemPatch) => void;
};

export function EditItemForm({ item, onSubmit }: Props) {
  const minQty = minNeededQty(item);
  const taken = claimedQty(item);
  const [itemName, setItemName] = useState(item.itemName);
  const [category, setCategory] = useState(item.category);
  const [note, setNote] = useState(item.note);
  const [neededQty, setNeededQty] = useState(Math.max(item.neededQty, minQty));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = itemName.trim();
    if (!trimmed) return;
    onSubmit({
      itemName: trimmed,
      category: category.trim(),
      note: note.trim(),
      neededQty: Math.max(neededQty, minQty),
    });
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-4 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
    >
      <div className="space-y-1.5">
        <Label htmlFor="edit-name">Artikel</Label>
        <Input
          id="edit-name"
          className={fieldClass}
          value={itemName}
          onChange={(e) => setItemName(e.target.value)}
          maxLength={80}
          required
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="edit-category">Kategorie (optional)</Label>
        <Input
          id="edit-category"
          className={fieldClass}
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          maxLength={40}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="edit-qty">Benötigte Stückzahl</Label>
        <QtyStepper id="edit-qty" value={neededQty} min={minQty} onChange={setNeededQty} />
        {taken > 0 && (
          <p className="text-sm text-muted-foreground">
            {taken} {taken === 1 ? "Stück ist" : "Stück sind"} schon übernommen – weniger geht
            nicht.
          </p>
        )}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="edit-note">Notiz (optional)</Label>
        <Input
          id="edit-note"
          className={fieldClass}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={120}
        />
      </div>
      <Button
        type="submit"
        disabled={!itemName.trim()}
        className="h-14 w-full rounded-2xl text-base font-semibold"
      >
        Speichern
      </Button>
    </form>
  );
}
