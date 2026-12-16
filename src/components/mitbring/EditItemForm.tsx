import { useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { QtyStepper } from "@/components/mitbring/QtyStepper";
import { errorText, fieldClass } from "@/components/mitbring/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { claimedQty, minNeededQty } from "@/lib/list-logic";
import { updateItem, type Item } from "@/lib/mitbring-api";

export type ItemPatch = Pick<Item, "category" | "itemName" | "note" | "neededQty">;

type Props = {
  listId: string;
  item: Item;
  adminKey: string | null;
  actorName: string;
  onDone: (patch: ItemPatch) => Promise<void>;
};

export function EditItemForm({ listId, item, adminKey, actorName, onDone }: Props) {
  const minQty = minNeededQty(item);
  const taken = claimedQty(item);
  const [itemName, setItemName] = useState(item.itemName);
  const [category, setCategory] = useState(item.category);
  const [note, setNote] = useState(item.note);
  const [neededQty, setNeededQty] = useState(Math.max(item.neededQty, minQty));

  const mutation = useMutation({
    mutationFn: (patch: ItemPatch) =>
      updateItem({
        listId,
        itemId: item.itemId,
        ...patch,
        actorName,
        ...(adminKey ? { adminKey } : {}),
      }),
    onSuccess: async (_data, patch) => {
      toast.success("Artikel geändert");
      await onDone(patch);
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = itemName.trim();
    if (!trimmed) return;
    mutation.mutate({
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
        disabled={mutation.isPending || !itemName.trim()}
        className="h-14 w-full rounded-2xl text-base font-semibold"
      >
        {mutation.isPending && <Loader2 className="size-5 animate-spin" />} Speichern
      </Button>
    </form>
  );
}
