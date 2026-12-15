import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, CalendarDays, Check, Loader2, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { QtyStepper } from "@/components/mitbring/QtyStepper";
import { ThemeToggle } from "@/components/mitbring/ThemeToggle";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  categories,
  categoryOf,
  formatDate,
  itemLabel,
  openQty,
  progress,
  selfClaimQty,
} from "@/lib/list-logic";
import {
  addItem,
  ApiError,
  claimItem,
  deleteItem,
  fetchList,
  unclaimItem,
  type Claim,
  type Item,
} from "@/lib/mitbring-api";
import { ADMIN_KEY_STORAGE, NAME_STORAGE, readStored, writeStored } from "@/lib/storage";
import { cn } from "@/lib/utils";

const SUGGESTED_CATEGORIES = ["Essen", "Getränke", "Zubehör"];
const fieldClass = "h-12 rounded-xl bg-card text-base md:text-base";
const errorText = (e: unknown) =>
  e instanceof ApiError ? e.message : "Keine Verbindung. Bitte versuch es noch einmal.";

export function GuestList({ listId }: { listId: string }) {
  const queryClient = useQueryClient();
  const queryKey = ["list", listId];
  const [adminKey, setAdminKey] = useState<string | null>(null);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [category, setCategory] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [claimTarget, setClaimTarget] = useState<Item | null>(null);
  const [unclaimTarget, setUnclaimTarget] = useState<{ item: Item; claim: Claim } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Item | null>(null);

  useEffect(() => {
    setAdminKey(readStored(ADMIN_KEY_STORAGE));
  }, []);

  const query = useQuery({
    queryKey,
    queryFn: () => fetchList(listId),
    refetchInterval: 8000,
    retry: (count, error) => !(error instanceof ApiError) && count < 2,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey });

  const unclaim = useMutation({
    mutationFn: unclaimItem,
    onSuccess: async () => {
      toast.success("Ausgetragen");
      await refresh();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const remove = useMutation({
    mutationFn: deleteItem,
    onSuccess: async () => {
      toast.success("Artikel gelöscht");
      await refresh();
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const backLink = adminKey ? (
    <Link
      to="/"
      search={{}}
      className="-ml-2 inline-flex h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-medium text-muted-foreground"
    >
      <ArrowLeft className="size-4" /> Alle Listen
    </Link>
  ) : null;

  if (!query.data) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col overflow-x-hidden px-4 py-6">
        {backLink}
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          {query.isError ? (
            <div className="rounded-3xl bg-card p-8 shadow-card">
              <h1 className="font-display text-2xl font-bold">
                {query.error instanceof ApiError
                  ? "Liste nicht gefunden"
                  : "Liste konnte nicht geladen werden"}
              </h1>
              <p className="mt-2 text-muted-foreground">
                {query.error instanceof ApiError
                  ? "Bitte prüfe den Link aus deiner Einladung."
                  : "Bitte prüfe deine Internetverbindung."}
              </p>
              <Button
                className="mt-6 h-12 rounded-xl px-6 text-base"
                onClick={() => query.refetch()}
              >
                Erneut versuchen
              </Button>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-muted-foreground" role="status">
              <Loader2 className="size-5 animate-spin" /> Liste wird geladen …
            </p>
          )}
        </div>
      </main>
    );
  }

  const { list, items } = query.data;
  const stats = progress(items);
  const allCategories = categories(items);
  const activeCategory = category && allCategories.includes(category) ? category : null;
  const visible = items.filter(
    (i) => (!onlyOpen || openQty(i) > 0) && (!activeCategory || categoryOf(i) === activeCategory),
  );
  const groups = allCategories
    .map((name) => ({ name, items: visible.filter((i) => categoryOf(i) === name) }))
    .filter((g) => g.items.length > 0);
  const date = formatDate(list.date);

  return (
    <main className="mx-auto min-h-dvh max-w-xl overflow-x-hidden px-4 pt-4 pb-32">
      {backLink}
      <header className="pt-2">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <p className="min-w-0 truncate text-sm font-semibold tracking-wide text-brand uppercase">
            PackIn · Mitbringliste
          </p>
          <ThemeToggle />
        </div>
        <h1 className="mt-1 font-display text-4xl leading-tight font-extrabold text-balance break-words">
          {list.title || "Mitbringliste"}
        </h1>
        {date && (
          <p className="mt-2 flex items-center gap-1.5 text-muted-foreground">
            <CalendarDays className="size-4" /> {date}
          </p>
        )}
      </header>

      <section className="mt-5 rounded-3xl bg-primary p-5 text-primary-foreground shadow-card">
        <div className="flex items-end justify-between gap-3">
          <p className="font-medium">
            {stats.needed === 0
              ? "Noch nichts auf der Liste"
              : stats.claimed === stats.needed
                ? "Alles vergeben 🎉"
                : `${stats.claimed} von ${stats.needed} vergeben`}
          </p>
          <p className="font-display text-3xl leading-none font-bold tabular-nums">
            {stats.percent}%
          </p>
        </div>
        <div
          role="progressbar"
          aria-label="Fortschritt"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={stats.percent}
          className="mt-4 h-3 overflow-hidden rounded-full bg-primary-foreground/20"
        >
          <div
            className="h-full rounded-full bg-highlight transition-[width] duration-500"
            style={{ width: `${stats.percent}%` }}
          />
        </div>
      </section>

      <div className="mt-5 grid grid-cols-2 gap-1 rounded-2xl bg-secondary p-1">
        {[
          { label: "Alle", value: false },
          { label: "Noch offen", value: true },
        ].map((f) => (
          <button
            key={f.label}
            type="button"
            aria-pressed={onlyOpen === f.value}
            onClick={() => setOnlyOpen(f.value)}
            className={cn(
              "h-11 rounded-xl text-base font-semibold transition-colors",
              onlyOpen === f.value ? "bg-card shadow-sm" : "text-muted-foreground",
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {allCategories.length > 1 && (
        <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="Kategorien">
          {[null, ...allCategories].map((c) => (
            <button
              key={c ?? "__alle"}
              type="button"
              aria-pressed={activeCategory === c}
              onClick={() => setCategory(c)}
              className={cn(
                "h-11 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors",
                activeCategory === c
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground",
              )}
            >
              {c ?? "Alle Kategorien"}
            </button>
          ))}
        </div>
      )}

      {groups.length === 0 ? (
        <div className="mt-6 rounded-3xl border border-dashed border-input p-8 text-center text-muted-foreground">
          {items.length === 0
            ? "Noch nichts auf der Liste. Füge den ersten Artikel hinzu!"
            : onlyOpen
              ? "Hier ist nichts mehr offen. 🎉"
              : "Keine Artikel in dieser Kategorie."}
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.name} className="mt-6">
            <h2 className="mb-2 px-1 text-sm font-bold tracking-wide text-muted-foreground uppercase">
              {group.name}
            </h2>
            <ul className="space-y-3">
              {group.items.map((item) => (
                <ItemCard
                  key={item.itemId}
                  item={item}
                  isAdmin={!!adminKey}
                  onClaim={() => setClaimTarget(item)}
                  onUnclaim={(claim) => setUnclaimTarget({ item, claim })}
                  onDelete={() => setDeleteTarget(item)}
                />
              ))}
            </ul>
          </section>
        ))
      )}

      <div className="fixed inset-x-0 bottom-0 z-40 bg-linear-to-t from-background via-background to-transparent px-4 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button
          className="mx-auto flex h-14 w-full max-w-xl rounded-2xl text-base font-semibold shadow-card"
          onClick={() => setAddOpen(true)}
        >
          <Plus className="size-5" /> Artikel hinzufügen
        </Button>
      </div>

      <Drawer open={addOpen} onOpenChange={setAddOpen} shouldScaleBackground={false}>
        <DrawerContent className="mx-auto max-h-[92dvh] max-w-xl rounded-t-3xl">
          <DrawerHeader className="text-left">
            <DrawerTitle className="font-display text-2xl">Artikel hinzufügen</DrawerTitle>
            <DrawerDescription>Was wird für die Feier noch gebraucht?</DrawerDescription>
          </DrawerHeader>
          <AddItemForm
            listId={listId}
            existingCategories={allCategories}
            onDone={async () => {
              setAddOpen(false);
              await refresh();
            }}
          />
        </DrawerContent>
      </Drawer>

      <Drawer
        open={!!claimTarget}
        onOpenChange={(open) => !open && setClaimTarget(null)}
        shouldScaleBackground={false}
      >
        <DrawerContent className="mx-auto max-h-[92dvh] max-w-xl rounded-t-3xl">
          {claimTarget && (
            <>
              <DrawerHeader className="text-left">
                <DrawerTitle className="font-display text-2xl">Ich bring’s mit</DrawerTitle>
                <DrawerDescription>{itemLabel(claimTarget)}</DrawerDescription>
              </DrawerHeader>
              <ClaimForm
                key={claimTarget.itemId}
                listId={listId}
                item={claimTarget}
                onDone={async () => {
                  setClaimTarget(null);
                  await refresh();
                }}
              />
            </>
          )}
        </DrawerContent>
      </Drawer>

      <AlertDialog open={!!unclaimTarget} onOpenChange={(o) => !o && setUnclaimTarget(null)}>
        <AlertDialogContent className="max-w-sm rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Wirklich austragen?</AlertDialogTitle>
            <AlertDialogDescription>
              {unclaimTarget &&
                `${unclaimTarget.claim.name} bringt „${unclaimTarget.item.itemName}“ dann nicht mehr mit.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="h-12 rounded-xl text-base">Abbrechen</AlertDialogCancel>
            <AlertDialogAction
              className="h-12 rounded-xl bg-destructive text-base text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (unclaimTarget)
                  unclaim.mutate({
                    listId,
                    itemId: unclaimTarget.item.itemId,
                    claimId: unclaimTarget.claim.claimId,
                  });
              }}
            >
              Austragen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent className="max-w-sm rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Artikel wirklich löschen?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget &&
                `„${deleteTarget.itemName}“ wird mit allen Einträgen von der Liste entfernt.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="h-12 rounded-xl text-base">Abbrechen</AlertDialogCancel>
            <AlertDialogAction
              className="h-12 rounded-xl bg-destructive text-base text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (deleteTarget && adminKey)
                  remove.mutate({ adminKey, listId, itemId: deleteTarget.itemId });
              }}
            >
              Löschen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}

function ItemCard({
  item,
  isAdmin,
  onClaim,
  onUnclaim,
  onDelete,
}: {
  item: Item;
  isAdmin: boolean;
  onClaim: () => void;
  onUnclaim: (claim: Claim) => void;
  onDelete: () => void;
}) {
  const open = openQty(item);
  const done = open === 0;
  return (
    <li
      className={cn(
        "rounded-3xl border bg-card p-4 shadow-card",
        done ? "border-done" : "border-transparent",
      )}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="min-w-0">
          <h3 className="font-display text-xl leading-snug font-bold break-words">
            {itemLabel(item)}
          </h3>
          {item.note && <p className="mt-0.5 break-words text-muted-foreground">{item.note}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {done ? (
            <span className="inline-flex h-8 items-center gap-1 rounded-full bg-done px-3 text-sm font-semibold text-done-foreground">
              <Check className="size-4" /> Vergeben
            </span>
          ) : (
            item.neededQty > 1 && (
              <span className="inline-flex h-8 items-center rounded-full bg-accent px-3 text-sm font-semibold text-accent-foreground">
                noch {open} offen
              </span>
            )
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={onDelete}
              aria-label={`${item.itemName} löschen`}
              className="flex size-11 items-center justify-center rounded-xl text-muted-foreground active:bg-destructive/10 active:text-destructive"
            >
              <Trash2 className="size-5" />
            </button>
          )}
        </div>
      </div>

      {item.claims.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {item.claims.map((claim) => (
            <li
              key={claim.claimId}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-2xl bg-muted py-1 pr-1 pl-3.5"
            >
              <p className="min-w-0 break-words">
                <span className="font-semibold">{claim.name}</span>
                {(item.neededQty > 1 || claim.qty > 1) && (
                  <span className="text-muted-foreground"> · {claim.qty}×</span>
                )}
                {claim.note && <span className="text-muted-foreground"> · {claim.note}</span>}
              </p>
              <button
                type="button"
                onClick={() => onUnclaim(claim)}
                aria-label={`${claim.name} austragen`}
                className="flex size-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground active:bg-card"
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {!done && (
        <Button
          variant="secondary"
          className="mt-3 h-12 w-full rounded-2xl bg-accent text-base font-semibold text-accent-foreground shadow-none hover:bg-accent/80"
          onClick={onClaim}
        >
          Ich bring’s mit
        </Button>
      )}
    </li>
  );
}

function ClaimForm({
  listId,
  item,
  onDone,
}: {
  listId: string;
  item: Item;
  onDone: () => Promise<void>;
}) {
  const open = Math.max(1, openQty(item));
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [qty, setQty] = useState(1);

  useEffect(() => {
    setName(readStored(NAME_STORAGE) ?? "");
  }, []);

  const mutation = useMutation({
    mutationFn: claimItem,
    onSuccess: async () => {
      toast.success("Eingetragen – danke!");
      await onDone();
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    writeStored(NAME_STORAGE, trimmed);
    mutation.mutate({
      listId,
      itemId: item.itemId,
      name: trimmed,
      qty: Math.min(qty, open),
      note: note.trim(),
    });
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-4 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
    >
      <div className="space-y-1.5">
        <Label htmlFor="claim-name">Dein Name</Label>
        <Input
          id="claim-name"
          className={fieldClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="given-name"
          maxLength={60}
          required
        />
      </div>
      {open > 1 && (
        <div className="space-y-1.5">
          <Label htmlFor="claim-qty">Wie viele bringst du mit? (noch {open} offen)</Label>
          <QtyStepper id="claim-qty" value={qty} max={open} onChange={setQty} />
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="claim-note">Notiz (optional)</Label>
        <Input
          id="claim-note"
          className={fieldClass}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="z. B. selbst gebacken"
          maxLength={120}
        />
      </div>
      <Button
        type="submit"
        disabled={mutation.isPending || !name.trim()}
        className="h-14 w-full rounded-2xl text-base font-semibold"
      >
        {mutation.isPending && <Loader2 className="size-5 animate-spin" />} Eintragen
      </Button>
    </form>
  );
}

function AddItemForm({
  listId,
  existingCategories,
  onDone,
}: {
  listId: string;
  existingCategories: string[];
  onDone: () => Promise<void>;
}) {
  const [itemName, setItemName] = useState("");
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [neededQty, setNeededQty] = useState(1);
  const [bringSelf, setBringSelf] = useState(false);
  const [selfName, setSelfName] = useState("");
  // null: "the full amount", which follows neededQty until a smaller one is picked.
  const [selfQty, setSelfQty] = useState<number | null>(null);
  const ownQty = selfClaimQty(selfQty, neededQty);

  useEffect(() => {
    setSelfName(readStored(NAME_STORAGE) ?? "");
  }, []);

  const suggestions = [
    ...new Set([...SUGGESTED_CATEGORIES, ...existingCategories.filter((c) => c !== "Sonstiges")]),
  ];

  const mutation = useMutation({
    mutationFn: async (input: Parameters<typeof addItem>[0] & { claimName: string | null }) => {
      const { claimName, ...item } = input;
      let itemId = await addItem(item);
      if (!claimName) return "added" as const;
      try {
        if (!itemId) {
          // The script sent no id: find the item we just created in the fresh list.
          const fresh = await fetchList(listId);
          itemId =
            fresh.items.filter((i) => i.itemName === item.itemName && i.claims.length === 0).at(-1)
              ?.itemId ?? "";
        }
        if (!itemId) return "claimFailed" as const;
        await claimItem({ listId, itemId, name: claimName, qty: ownQty, note: "" });
        return "claimed" as const;
      } catch {
        return "claimFailed" as const;
      }
    },
    onSuccess: async (result) => {
      if (result === "claimed") toast.success("Hinzugefügt und für dich eingetragen");
      else if (result === "added") toast.success("Artikel hinzugefügt");
      else
        toast.error(
          "Artikel angelegt, aber das Eintragen hat nicht geklappt. Bitte trag dich in der Liste ein.",
        );
      await onDone();
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = itemName.trim();
    const claimName = bringSelf ? selfName.trim() : null;
    if (!trimmed || claimName === "") return;
    if (claimName) writeStored(NAME_STORAGE, claimName);
    mutation.mutate({
      listId,
      itemName: trimmed,
      category: category.trim(),
      note: note.trim(),
      neededQty,
      claimName,
    });
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-4 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
    >
      <div className="space-y-1.5">
        <Label htmlFor="item-name">Artikel</Label>
        <Input
          id="item-name"
          className={fieldClass}
          value={itemName}
          onChange={(e) => setItemName(e.target.value)}
          placeholder="z. B. Baguette"
          maxLength={80}
          required
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="item-category">Kategorie (optional)</Label>
        <div className="flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={category === s}
              onClick={() => setCategory(category === s ? "" : s)}
              className={cn(
                "h-11 rounded-full border px-4 text-sm font-semibold transition-colors",
                category === s
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card",
              )}
            >
              {s}
            </button>
          ))}
        </div>
        <Input
          id="item-category"
          className={fieldClass}
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          placeholder="oder eigene Kategorie"
          maxLength={40}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="item-qty">Benötigte Stückzahl</Label>
        <QtyStepper id="item-qty" value={neededQty} onChange={setNeededQty} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="item-note">Notiz (optional)</Label>
        <Input
          id="item-note"
          className={fieldClass}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="z. B. gerne vegetarisch"
          maxLength={120}
        />
      </div>
      <div className="rounded-2xl bg-muted p-3">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
          <Checkbox
            checked={bringSelf}
            onCheckedChange={(v) => setBringSelf(v === true)}
            className="size-6 rounded-md"
          />
          <span className="min-w-0">Ich bringe das direkt selbst mit</span>
        </label>
        {bringSelf && (
          <div className="mt-3 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="self-name">Dein Name</Label>
              <Input
                id="self-name"
                className={fieldClass}
                value={selfName}
                onChange={(e) => setSelfName(e.target.value)}
                autoComplete="given-name"
                maxLength={60}
                required
              />
            </div>
            {neededQty > 1 && (
              <div className="space-y-1.5">
                <Label htmlFor="self-qty">Wie viele bringst du mit? (von {neededQty})</Label>
                <QtyStepper id="self-qty" value={ownQty} max={neededQty} onChange={setSelfQty} />
              </div>
            )}
          </div>
        )}
      </div>
      <Button
        type="submit"
        disabled={mutation.isPending || !itemName.trim() || (bringSelf && !selfName.trim())}
        className="h-14 w-full rounded-2xl text-base font-semibold"
      >
        {mutation.isPending && <Loader2 className="size-5 animate-spin" />} Hinzufügen
      </Button>
    </form>
  );
}
