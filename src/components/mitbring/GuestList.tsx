import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  CloudOff,
  Euro,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { EditItemForm, type ItemPatch } from "@/components/mitbring/EditItemForm";
import type { ExpenseDraft } from "@/components/mitbring/ExpenseForm";
import { NamePicker, Segmented } from "@/components/mitbring/fields";
import { HelpButton } from "@/components/mitbring/HelpButton";
import { MyListBar } from "@/components/mitbring/MyListBar";
import { PackSplit } from "@/components/mitbring/PackSplit";
import { QtyStepper } from "@/components/mitbring/QtyStepper";
import { fieldClass } from "@/components/mitbring/shared";
import { ThemeToggle } from "@/components/mitbring/ThemeToggle";
import { onItems, useList, useListMutation } from "@/components/mitbring/use-list";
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
import { copyText, deliverTextFile } from "@/lib/clipboard";
import {
  canEditItem,
  canToggleBought,
  categories,
  categoryOf,
  formatDate,
  isTemp,
  itemLabel,
  maxClaimQty,
  myClaims,
  openLabel,
  openQty,
  progress,
  sameName,
  selfClaimQty,
  shoppingList,
  tempId,
  withBought,
  withClaim,
  withClaimPatch,
  withItem,
  withItemPatch,
  withoutClaim,
  withoutItem,
} from "@/lib/list-logic";
import {
  addItem,
  ApiError,
  claimItem,
  deleteItem,
  fetchList,
  toggleBought,
  unclaimItem,
  updateClaim,
  updateItem,
  type Claim,
  type Item,
} from "@/lib/mitbring-api";
import { knownNames, renamedTo } from "@/lib/split-logic";
import {
  ADMIN_KEY_STORAGE,
  NAME_STORAGE,
  listCategoryStorage,
  listTabStorage,
  listViewStorage,
  readSession,
  readStored,
  writeSession,
  writeStored,
} from "@/lib/storage";
import { cn } from "@/lib/utils";

const SUGGESTED_CATEGORIES = ["Essen", "Getränke", "Zubehör"];
const FILTERS = ["all", "open", "mine"] as const;
type Filter = (typeof FILTERS)[number];
const isFilter = (v: string | null): v is Filter => FILTERS.includes(v as Filter);

const VIEWS = [
  { value: "list", label: "Mitbringliste" },
  { value: "split", label: "PackSplit" },
] as const;
type View = (typeof VIEWS)[number]["value"];

type NewItem = {
  item: Item;
  /** Set when the guest brings it themselves: claim this many under this name. */
  claim: { name: string; qty: number } | null;
};

/** invitedAs: the name from a personal invitation (?fuer=), read once and then removed. */
export function GuestList({ listId, invitedAs }: { listId: string; invitedAs?: string }) {
  const navigate = useNavigate();
  // A personal link for someone else than the name on this device: ask who is here.
  const [invitePrompt, setInvitePrompt] = useState<string | null>(null);
  const [adminKey, setAdminKey] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [filter, setFilterState] = useState<Filter>("all");
  const [category, setCategoryState] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [claimTarget, setClaimTarget] = useState<Item | null>(null);
  const [editTarget, setEditTarget] = useState<Item | null>(null);
  const [unclaimTarget, setUnclaimTarget] = useState<{ item: Item; claim: Claim } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Item | null>(null);
  const [claimEditTarget, setClaimEditTarget] = useState<{ item: Item; claim: Claim } | null>(null);
  const [view, setViewState] = useState<View>("list");
  // Just ticked as bought in "Meine": offer to put its costs into PackSplit.
  const [costPrompt, setCostPrompt] = useState<{ item: Item; claim: Claim } | null>(null);
  const [expenseDraft, setExpenseDraft] = useState<ExpenseDraft | null>(null);

  useEffect(() => {
    setAdminKey(readStored(ADMIN_KEY_STORAGE));
    setName(readStored(NAME_STORAGE) ?? "");
    // The tab and category picked before a reload, in this browser tab only.
    const tab = readSession(listTabStorage(listId));
    if (isFilter(tab)) setFilterState(tab);
    setCategoryState(readSession(listCategoryStorage(listId)));
    const storedView = readSession(listViewStorage(listId));
    if (storedView === "list" || storedView === "split") setViewState(storedView);
  }, [listId]);

  const setView = (next: View) => {
    setViewState(next);
    writeSession(listViewStorage(listId), next);
  };
  const setFilter = (next: Filter) => {
    setFilterState(next);
    writeSession(listTabStorage(listId), next);
  };
  const setCategory = (next: string | null) => {
    setCategoryState(next);
    writeSession(listCategoryStorage(listId), next);
  };
  const saveName = (next: string) => {
    writeStored(NAME_STORAGE, next);
    setName(next);
  };

  useEffect(() => {
    if (invitedAs === undefined) return;
    // Out of the address at once: guests re-share the link, and it must stay neutral.
    void navigate({ to: "/", search: { list: listId }, replace: true });
    const invited = invitedAs.trim().slice(0, 60);
    if (!invited) return;
    const stored = (readStored(NAME_STORAGE) ?? "").trim();
    if (stored && !sameName(stored, invited)) {
      setInvitePrompt(invited);
      return;
    }
    writeStored(NAME_STORAGE, invited);
    setName(invited);
  }, [invitedAs, listId, navigate]);

  const query = useList(listId);

  // The admin renamed this person: follow, so new entries land under the new name.
  const renames = query.data?.renames;
  useEffect(() => {
    if (!renames || !name) return;
    const next = renamedTo(renames, name);
    if (!next) return;
    writeStored(NAME_STORAGE, next);
    setName(next);
    toast.info(`Dein Name heißt jetzt „${next}“`);
  }, [renames, name]);

  const toggle = useListMutation(listId, {
    mutationFn: toggleBought,
    patch: onItems((items, i) => withBought(items, i.itemId, i.claimId, i.bought)),
  });
  const unclaim = useListMutation(listId, {
    mutationFn: unclaimItem,
    patch: onItems((items, i) => withoutClaim(items, i.itemId, i.claimId)),
    success: () => "Ausgetragen",
  });
  const remove = useListMutation(listId, {
    mutationFn: deleteItem,
    patch: onItems((items, i) => withoutItem(items, i.itemId)),
    success: () => "Artikel gelöscht",
  });
  const adjustClaim = useListMutation(listId, {
    mutationFn: (i: {
      itemId: string;
      claimId: string;
      name: string;
      qty: number;
      note: string;
      adminKey: string;
    }) => updateClaim({ listId, ...i, actorName: name || "Admin" }),
    patch: onItems((items, i) =>
      withClaimPatch(items, i.itemId, i.claimId, { name: i.name, qty: i.qty, note: i.note }),
    ),
    success: () => "Eintrag angepasst",
  });
  const edit = useListMutation(listId, {
    mutationFn: (i: {
      itemId: string;
      patch: ItemPatch;
      actorName: string;
      adminKey: string | null;
    }) =>
      updateItem({
        listId,
        itemId: i.itemId,
        ...i.patch,
        actorName: i.actorName,
        ...(i.adminKey ? { adminKey: i.adminKey } : {}),
      }),
    patch: onItems((items, i) => withItemPatch(items, i.itemId, i.patch)),
    success: () => "Artikel geändert",
  });
  const claim = useListMutation(listId, {
    mutationFn: ({
      claim: c,
      itemId,
      actorName,
    }: {
      itemId: string;
      claim: Claim;
      actorName: string;
    }) => claimItem({ listId, itemId, name: c.name, qty: c.qty, note: c.note, actorName }),
    patch: onItems((items, i) => withClaim(items, i.itemId, i.claim)),
    success: (i) =>
      sameName(i.claim.name, i.actorName)
        ? "Eingetragen – danke!"
        : `Für ${i.claim.name} eingetragen`,
  });
  const add = useListMutation(listId, {
    mutationFn: async ({ item, claim: own }: NewItem) => {
      let itemId = await addItem({
        listId,
        category: item.category,
        itemName: item.itemName,
        note: item.note,
        neededQty: item.neededQty,
        createdBy: item.createdBy,
      });
      if (!own) return "added" as const;
      try {
        if (!itemId) {
          // The script sent no id: find the item we just created in the fresh list.
          const fresh = await fetchList(listId);
          itemId =
            fresh.items.filter((i) => i.itemName === item.itemName && i.claims.length === 0).at(-1)
              ?.itemId ?? "";
        }
        if (!itemId) return "claimFailed" as const;
        await claimItem({
          listId,
          itemId,
          name: own.name,
          qty: own.qty,
          note: "",
          actorName: own.name,
        });
        return "claimed" as const;
      } catch {
        return "claimFailed" as const;
      }
    },
    patch: onItems((items, i) => withItem(items, i.item)),
    success: (_input, result) => {
      if (result === "claimed") return "Hinzugefügt und für dich eingetragen";
      if (result === "added") return "Artikel hinzugefügt";
      toast.error(
        "Artikel angelegt, aber das Eintragen hat nicht geklappt. Bitte trag dich in der Liste ein.",
      );
      return null;
    },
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
  const mode = list.mode;
  const activeView: View = mode === "potluck" ? "list" : mode === "splitwise" ? "split" : view;
  // Expenses can still be added: PackSplit is on and not settled yet.
  const canAddCosts = mode === "both" && list.financeStatus === "open";
  const linkedClaimIds = new Set(query.data.expenses.map((e) => e.linkedClaimId).filter(Boolean));
  const names = knownNames(query.data, name);
  const stats = progress(items);
  const allCategories = categories(items);
  const activeCategory = category && allCategories.includes(category) ? category : null;
  const mineCount = myClaims(items, name).length;
  const inMine = filter === "mine";
  const visible = items.filter(
    (i) =>
      (filter !== "open" || openQty(i) > 0) &&
      (!inMine || i.claims.some((c) => sameName(c.name, name))) &&
      (!activeCategory || categoryOf(i) === activeCategory),
  );
  const groups = allCategories
    .map((groupName) => ({
      name: groupName,
      items: visible.filter((i) => categoryOf(i) === groupName),
    }))
    .filter((g) => g.items.length > 0);
  const date = formatDate(list.date);
  const exportText = shoppingList(list.title, items, name);

  const copyShoppingList = async () => {
    if (await copyText(exportText))
      toast.success("Einkaufsliste kopiert – jetzt in Notizen oder WhatsApp einfügen");
    else toast.error("Kopieren hat nicht geklappt");
  };
  const downloadShoppingList = () => {
    const slug = (list.title || "PackIn").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
    void deliverTextFile(exportText, `Einkaufsliste-${slug || "PackIn"}.txt`);
    toast.success("Einkaufsliste als .txt gespeichert");
  };

  const filters: { label: string; value: Filter; count?: number }[] = [
    { label: "Alle", value: "all" },
    { label: "Noch offen", value: "open" },
    { label: "Meine", value: "mine", count: mineCount },
  ];

  return (
    <main className="mx-auto min-h-dvh max-w-xl overflow-x-hidden px-4 pt-4 pb-32">
      {backLink}
      <header className="pt-2">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <p className="min-w-0 truncate text-sm font-semibold tracking-wide text-brand uppercase">
            PackIn · {activeView === "split" ? "PackSplit" : "Mitbringliste"}
          </p>
          <div className="flex shrink-0 items-center gap-1">
            <HelpButton mode={mode} />
            <ThemeToggle />
          </div>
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

      {query.isError && (
        <p
          role="status"
          className="mt-4 flex items-center gap-2 rounded-2xl bg-muted px-4 py-3 text-sm text-muted-foreground"
        >
          <CloudOff className="size-4 shrink-0" />
          {query.error instanceof ApiError
            ? "Die Liste konnte gerade nicht aktualisiert werden."
            : "Keine Verbindung – du siehst den zuletzt geladenen Stand."}
        </p>
      )}

      {mode === "both" && (
        <Segmented
          className="mt-5"
          label="Bereich"
          options={VIEWS}
          value={activeView}
          onChange={setView}
        />
      )}

      {activeView === "split" ? (
        <PackSplit
          listId={listId}
          data={query.data}
          name={name}
          onName={saveName}
          adminKey={adminKey}
          draft={expenseDraft}
          onDraftHandled={() => setExpenseDraft(null)}
        />
      ) : (
        <>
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

          <div className="mt-5 grid grid-cols-3 gap-1 rounded-2xl bg-secondary p-1">
            {filters.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={filter === f.value}
                onClick={() => setFilter(f.value)}
                className={cn(
                  "flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl px-1 text-[0.95rem] font-semibold transition-colors",
                  filter === f.value ? "bg-card shadow-sm" : "text-muted-foreground",
                )}
              >
                <span className="truncate">{f.label}</span>
                {f.count !== undefined && (
                  <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground tabular-nums">
                    {f.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          {inMine && (
            <MyListBar
              name={name}
              count={mineCount}
              onName={saveName}
              onCopy={copyShoppingList}
              onDownload={downloadShoppingList}
            />
          )}

          {allCategories.length > 1 && (
            <div
              className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1"
              aria-label="Kategorien"
            >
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
                : inMine
                  ? name
                    ? "Du hast noch nichts übernommen."
                    : "Trag oben deinen Namen ein, um deine Einträge zu sehen."
                  : filter === "open"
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
                      canEdit={canEditItem(item, name, !!adminKey)}
                      canToggle={(c) => canToggleBought(c, name, inMine)}
                      isLinked={(c) => linkedClaimIds.has(c.claimId)}
                      onAdjust={
                        adminKey ? (c) => setClaimEditTarget({ item, claim: c }) : undefined
                      }
                      onClaim={() => setClaimTarget(item)}
                      onUnclaim={(c) => setUnclaimTarget({ item, claim: c })}
                      onToggle={(c, bought) => {
                        toggle.mutate({
                          listId,
                          itemId: item.itemId,
                          claimId: c.claimId,
                          bought,
                          actorName: name,
                        });
                        if (bought && canAddCosts && !linkedClaimIds.has(c.claimId)) {
                          setCostPrompt({ item, claim: c });
                        }
                      }}
                      onEdit={() => setEditTarget(item)}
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
        </>
      )}

      <Drawer open={addOpen} onOpenChange={setAddOpen} shouldScaleBackground={false}>
        <DrawerContent className="mx-auto max-h-[92dvh] max-w-xl rounded-t-3xl">
          <DrawerHeader className="text-left">
            <DrawerTitle className="font-display text-2xl">Artikel hinzufügen</DrawerTitle>
            <DrawerDescription>Was wird für die Feier noch gebraucht?</DrawerDescription>
          </DrawerHeader>
          <AddItemForm
            existingCategories={allCategories}
            initialName={name}
            onName={saveName}
            onSubmit={(input) => {
              setAddOpen(false);
              add.mutate(input);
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
                <DrawerTitle className="font-display text-2xl">
                  {adminKey ? "Eintragen" : "Ich bring’s mit"}
                </DrawerTitle>
                <DrawerDescription>
                  {adminKey
                    ? `${itemLabel(claimTarget)} – auch für Gäste ohne App`
                    : itemLabel(claimTarget)}
                </DrawerDescription>
              </DrawerHeader>
              <ClaimForm
                key={claimTarget.itemId}
                item={claimTarget}
                initialName={adminKey ? "" : name}
                // The admin assigns for others: their names are offered, the own name stays.
                names={adminKey ? names : null}
                onName={adminKey ? () => undefined : saveName}
                onSubmit={(c) => {
                  const itemId = claimTarget.itemId;
                  setClaimTarget(null);
                  claim.mutate({ itemId, claim: c, actorName: name || c.name });
                }}
              />
            </>
          )}
        </DrawerContent>
      </Drawer>

      <Drawer
        open={!!editTarget}
        onOpenChange={(open) => !open && setEditTarget(null)}
        shouldScaleBackground={false}
      >
        <DrawerContent className="mx-auto max-h-[92dvh] max-w-xl rounded-t-3xl">
          {editTarget && (
            <>
              <DrawerHeader className="text-left">
                <DrawerTitle className="font-display text-2xl">Artikel bearbeiten</DrawerTitle>
                <DrawerDescription>{itemLabel(editTarget)}</DrawerDescription>
              </DrawerHeader>
              <EditItemForm
                key={editTarget.itemId}
                item={editTarget}
                onSubmit={(patch) => {
                  const itemId = editTarget.itemId;
                  setEditTarget(null);
                  edit.mutate({ itemId, patch, actorName: name, adminKey });
                }}
              />
            </>
          )}
        </DrawerContent>
      </Drawer>

      <Drawer
        open={!!claimEditTarget}
        onOpenChange={(open) => !open && setClaimEditTarget(null)}
        shouldScaleBackground={false}
      >
        <DrawerContent className="mx-auto max-h-[92dvh] max-w-xl rounded-t-3xl">
          {claimEditTarget && (
            <>
              <DrawerHeader className="text-left">
                <DrawerTitle className="font-display text-2xl">Eintrag anpassen</DrawerTitle>
                <DrawerDescription>{itemLabel(claimEditTarget.item)}</DrawerDescription>
              </DrawerHeader>
              <ClaimEditForm
                key={claimEditTarget.claim.claimId}
                item={claimEditTarget.item}
                claim={claimEditTarget.claim}
                names={names}
                onSubmit={(patch) => {
                  const { item, claim: c } = claimEditTarget;
                  setClaimEditTarget(null);
                  if (adminKey)
                    adjustClaim.mutate({
                      itemId: item.itemId,
                      claimId: c.claimId,
                      ...patch,
                      adminKey,
                    });
                }}
              />
            </>
          )}
        </DrawerContent>
      </Drawer>

      <AlertDialog open={!!invitePrompt} onOpenChange={(o) => !o && setInvitePrompt(null)}>
        <AlertDialogContent className="max-w-sm rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Bist du {invitePrompt}?</AlertDialogTitle>
            <AlertDialogDescription>
              Diese Einladung ist für {invitePrompt}. Auf diesem Gerät bist du als {name}{" "}
              eingetragen.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="h-12 rounded-xl text-base">
              Nein, ich bin {name}
            </AlertDialogCancel>
            <AlertDialogAction
              className="h-12 rounded-xl text-base"
              onClick={() => invitePrompt && saveName(invitePrompt)}
            >
              Ja, ich bin {invitePrompt}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!costPrompt} onOpenChange={(o) => !o && setCostPrompt(null)}>
        <AlertDialogContent className="max-w-sm rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Besorgt – danke!</AlertDialogTitle>
            <AlertDialogDescription>
              Möchtest du die Kosten dafür direkt in PackSplit eintragen?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="h-12 rounded-xl text-base">Nein, danke</AlertDialogCancel>
            <AlertDialogAction
              className="h-12 rounded-xl text-base"
              onClick={() => {
                if (!costPrompt) return;
                const { item, claim: c } = costPrompt;
                setExpenseDraft({
                  title: c.qty > 1 ? `${c.qty}× ${item.itemName}` : item.itemName,
                  paidBy: c.name,
                  linkedItemId: item.itemId,
                  linkedClaimId: c.claimId,
                });
                setView("split");
              }}
            >
              Ja, eintragen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
                    actorName: name,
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
                if (deleteTarget)
                  remove.mutate({
                    listId,
                    itemId: deleteTarget.itemId,
                    actorName: name,
                    ...(adminKey ? { adminKey } : {}),
                  });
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
  canEdit,
  canToggle,
  isLinked,
  onAdjust,
  onClaim,
  onUnclaim,
  onToggle,
  onEdit,
  onDelete,
}: {
  item: Item;
  canEdit: boolean;
  /** Whether this claim gets the "besorgt" checkbox (own claims in "Meine"). */
  canToggle: (claim: Claim) => boolean;
  /** Whether an expense in PackSplit points to this claim. */
  isLinked: (claim: Claim) => boolean;
  /** Admin only: change who brings how many. */
  onAdjust: ((claim: Claim) => void) | undefined;
  onClaim: () => void;
  onUnclaim: (claim: Claim) => void;
  onToggle: (claim: Claim, bought: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const done = openQty(item) === 0;
  // Just added here and not saved yet: shown, but nothing can be done with it.
  const saving = isTemp(item.itemId);
  const iconButton =
    "flex size-11 items-center justify-center rounded-xl text-muted-foreground transition-colors";
  return (
    <li
      aria-busy={saving}
      className={cn(
        "min-w-0 rounded-3xl border bg-card p-4 shadow-card transition-opacity",
        done ? "border-done" : "border-transparent",
        saving && "opacity-60",
      )}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="min-w-0">
          <h3 className="font-display text-xl leading-snug font-bold break-words">
            {itemLabel(item)}
          </h3>
          {item.note && <p className="mt-0.5 break-words text-muted-foreground">{item.note}</p>}
          {item.createdBy && (
            <p className="mt-0.5 text-sm break-words text-muted-foreground">
              hinzugefügt von {item.createdBy}
            </p>
          )}
          {saving ? (
            <span className="mt-2 inline-flex h-8 items-center gap-1.5 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> wird gespeichert …
            </span>
          ) : done ? (
            <span className="mt-2 inline-flex h-8 items-center gap-1 rounded-full bg-done px-3 text-sm font-semibold text-done-foreground">
              <Check className="size-4" /> Vergeben
            </span>
          ) : (
            item.neededQty > 1 && (
              <span className="mt-2 inline-flex h-8 items-center rounded-full bg-accent px-3 text-sm font-semibold text-accent-foreground">
                {openLabel(item)}
              </span>
            )
          )}
        </div>
        {canEdit && !saving && (
          <div className="-mt-1.5 -mr-1.5 flex shrink-0 items-center">
            <button
              type="button"
              onClick={onEdit}
              aria-label={`${item.itemName} bearbeiten`}
              className={cn(iconButton, "active:bg-accent active:text-accent-foreground")}
            >
              <Pencil className="size-5" />
            </button>
            <button
              type="button"
              onClick={onDelete}
              aria-label={`${item.itemName} löschen`}
              className={cn(iconButton, "active:bg-destructive/10 active:text-destructive")}
            >
              <Trash2 className="size-5" />
            </button>
          </div>
        )}
      </div>

      {item.claims.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {item.claims.map((claim) => {
            const pending = saving || isTemp(claim.claimId);
            const toggleable = !pending && canToggle(claim);
            return (
              <li
                key={claim.claimId}
                className={cn(
                  "grid min-h-12 items-center gap-1 rounded-2xl bg-muted py-1 pr-1",
                  toggleable
                    ? "grid-cols-[auto_minmax(0,1fr)_auto] pl-1"
                    : "grid-cols-[minmax(0,1fr)_auto] pl-3",
                  pending && "opacity-60",
                )}
              >
                {toggleable && (
                  <label className="flex size-10 shrink-0 cursor-pointer items-center justify-center">
                    <Checkbox
                      checked={claim.bought}
                      onCheckedChange={(v) => onToggle(claim, v === true)}
                      aria-label={`${item.itemName} besorgt`}
                      className="size-6 rounded-md"
                    />
                  </label>
                )}
                <p className="min-w-0 break-words">
                  <span className="font-semibold">{claim.name}</span>
                  <span className="text-muted-foreground"> · {claim.qty}x</span>
                  {claim.note && <span className="text-muted-foreground"> · {claim.note}</span>}
                  {claim.bought &&
                    (toggleable ? (
                      <span className="text-muted-foreground"> · besorgt</span>
                    ) : (
                      <span className="ml-1.5 inline-flex h-6 items-center gap-1 rounded-full bg-done px-2 align-middle text-xs font-semibold text-done-foreground">
                        <Check className="size-3.5" /> besorgt
                      </span>
                    ))}
                  {isLinked(claim) && (
                    <span className="ml-1.5 inline-flex h-6 items-center gap-1 rounded-full bg-accent px-2 align-middle text-xs font-semibold text-accent-foreground">
                      <Euro className="size-3.5" /> in PackSplit
                    </span>
                  )}
                </p>
                {pending ? (
                  <span className="flex size-10 items-center justify-center text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" aria-label="wird gespeichert" />
                  </span>
                ) : (
                  <div className="flex shrink-0">
                    {onAdjust && (
                      <button
                        type="button"
                        onClick={() => onAdjust(claim)}
                        aria-label={`Eintrag von ${claim.name} anpassen`}
                        className="flex size-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground active:bg-card"
                      >
                        <Pencil className="size-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onUnclaim(claim)}
                      aria-label={`${claim.name} austragen`}
                      className="flex size-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground active:bg-card"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!done && !saving && (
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

/** Admin only: rename a claim, change its amount or note. */
function ClaimEditForm({
  item,
  claim,
  names,
  onSubmit,
}: {
  item: Item;
  claim: Claim;
  names: string[];
  onSubmit: (patch: { name: string; qty: number; note: string }) => void;
}) {
  const max = maxClaimQty(item, claim.claimId);
  const [name, setName] = useState(claim.name);
  const [qty, setQty] = useState(Math.min(claim.qty, max));
  const [note, setNote] = useState(claim.note);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) onSubmit({ name: name.trim(), qty, note: note.trim() });
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-4 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
    >
      <NamePicker
        id="adjust-name"
        label="Wer bringt es mit?"
        value={name}
        onChange={setName}
        names={names}
      />
      {max > 1 && (
        <div className="space-y-1.5">
          <Label htmlFor="adjust-qty">Wie viele? (höchstens {max})</Label>
          <QtyStepper id="adjust-qty" value={qty} max={max} onChange={setQty} />
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="adjust-note">Notiz (optional)</Label>
        <Input
          id="adjust-note"
          className={fieldClass}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={120}
        />
      </div>
      <Button
        type="submit"
        disabled={!name.trim()}
        className="h-14 w-full rounded-2xl text-base font-semibold"
      >
        Speichern
      </Button>
    </form>
  );
}

function ClaimForm({
  item,
  initialName,
  names,
  onName,
  onSubmit,
}: {
  item: Item;
  initialName: string;
  /** Set for the admin, who picks whom to assign it to. */
  names: string[] | null;
  onName: (name: string) => void;
  onSubmit: (claim: Claim) => void;
}) {
  const open = Math.max(1, openQty(item));
  const [name, setName] = useState(initialName);
  const [note, setNote] = useState("");
  const [qty, setQty] = useState(1);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onName(trimmed);
    onSubmit({
      claimId: tempId(),
      name: trimmed,
      qty: Math.min(qty, open),
      note: note.trim(),
      bought: false,
    });
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-4 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
    >
      {names ? (
        <NamePicker
          id="claim-name"
          label="Wer bringt es mit?"
          value={name}
          onChange={setName}
          names={names}
        />
      ) : (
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
      )}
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
        disabled={!name.trim()}
        className="h-14 w-full rounded-2xl text-base font-semibold"
      >
        Eintragen
      </Button>
    </form>
  );
}

function AddItemForm({
  existingCategories,
  initialName,
  onName,
  onSubmit,
}: {
  existingCategories: string[];
  initialName: string;
  onName: (name: string) => void;
  onSubmit: (input: NewItem) => void;
}) {
  const [itemName, setItemName] = useState("");
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [neededQty, setNeededQty] = useState(1);
  const [bringSelf, setBringSelf] = useState(false);
  const [selfName, setSelfName] = useState(initialName);
  // null: "the full amount", which follows neededQty until a smaller one is picked.
  const [selfQty, setSelfQty] = useState<number | null>(null);
  const ownQty = selfClaimQty(selfQty, neededQty);

  const suggestions = [
    ...new Set([...SUGGESTED_CATEGORIES, ...existingCategories.filter((c) => c !== "Sonstiges")]),
  ];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = itemName.trim();
    const createdBy = selfName.trim();
    const claimName = bringSelf ? createdBy : null;
    if (!trimmed || claimName === "") return;
    if (createdBy) onName(createdBy);
    onSubmit({
      item: {
        itemId: tempId(),
        itemName: trimmed,
        category: category.trim(),
        note: note.trim(),
        neededQty,
        createdBy,
        claims: claimName
          ? [{ claimId: tempId(), name: claimName, qty: ownQty, note: "", bought: false }]
          : [],
      },
      claim: claimName ? { name: claimName, qty: ownQty } : null,
    });
  };

  const nameField = (
    <div className="space-y-1.5">
      <Label htmlFor="self-name">{bringSelf ? "Dein Name" : "Dein Name (optional)"}</Label>
      <Input
        id="self-name"
        className={fieldClass}
        value={selfName}
        onChange={(e) => setSelfName(e.target.value)}
        autoComplete="given-name"
        maxLength={60}
        required={bringSelf}
      />
      {!bringSelf && (
        <p className="text-sm text-muted-foreground">
          Mit Namen kannst du den Artikel später ändern oder löschen.
        </p>
      )}
    </div>
  );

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
            {nameField}
            {neededQty > 1 && (
              <div className="space-y-1.5">
                <Label htmlFor="self-qty">Wie viele bringst du mit? (von {neededQty})</Label>
                <QtyStepper id="self-qty" value={ownQty} max={neededQty} onChange={setSelfQty} />
              </div>
            )}
          </div>
        )}
      </div>
      {!bringSelf && !initialName && nameField}
      <Button
        type="submit"
        disabled={!itemName.trim() || (bringSelf && !selfName.trim())}
        className="h-14 w-full rounded-2xl text-base font-semibold"
      >
        Hinzufügen
      </Button>
    </form>
  );
}
