import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Link2, Loader2, Pencil, Plus, Trash2, User, Users, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { NamePicker, Stepper } from "@/components/mitbring/fields";
import { errorText, fieldClass } from "@/components/mitbring/shared";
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
import { copyText } from "@/lib/clipboard";
import { formatDate, inviteText, inviteUrl, sameName } from "@/lib/list-logic";
import {
  addPerson,
  deletePerson,
  fetchPeople,
  resolvePaypalRequest,
  setMembership,
  updatePerson,
  type ListInfo,
  type Person,
} from "@/lib/mitbring-api";
import { MAX_HEADCOUNT, paypalUser } from "@/lib/split-logic";
import { NAME_STORAGE, readStored } from "@/lib/storage";
import { cn } from "@/lib/utils";

const peopleKey = (adminKey: string) => ["adminPeople", adminKey];
const shortLink = (link: string) => link.replace(/^https:\/\//, "");
const actorName = () => readStored(NAME_STORAGE) ?? "";

export function usePeople(adminKey: string) {
  return useQuery({ queryKey: peopleKey(adminKey), queryFn: () => fetchPeople(adminKey) });
}

/** Shown at once; on error the old state comes back, and a reload puts it right either way. */
function usePeopleMutation<T>(
  adminKey: string,
  options: {
    mutationFn: (input: T) => Promise<unknown>;
    patch?: (people: Person[], input: T) => Person[];
    success?: (input: T, result: unknown) => string | null;
  },
) {
  const queryClient = useQueryClient();
  const key = peopleKey(adminKey);
  return useMutation({
    mutationFn: options.mutationFn,
    onMutate: async (input: T) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<Person[]>(key);
      if (previous && options.patch) queryClient.setQueryData(key, options.patch(previous, input));
      return { previous };
    },
    onError: (e, _input, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
      toast.error(errorText(e));
    },
    onSuccess: (result, input) => {
      const text = options.success?.(input, result);
      if (text) toast.success(text);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

const patchPerson = (people: Person[], personId: string, change: Partial<Person>) =>
  people.map((p) => (p.personId === personId ? { ...p, ...change } : p));

export function PeopleTab({ adminKey, lists }: { adminKey: string; lists: ListInfo[] }) {
  const query = usePeople(adminKey);
  const [editing, setEditing] = useState<Person | "new" | null>(null);

  const resolve = usePeopleMutation(adminKey, {
    mutationFn: (i: { person: Person; approve: boolean }) =>
      resolvePaypalRequest({
        adminKey,
        actorName: actorName(),
        personId: i.person.personId,
        approve: i.approve,
      }),
    patch: (people, { person, approve }) =>
      patchPerson(people, person.personId, {
        paypalRequest: "",
        ...(approve ? { paypalLink: person.paypalRequest } : {}),
      }),
    success: ({ person, approve }) =>
      approve ? `Neuer PayPal-Link für ${person.name} gilt jetzt` : "Änderung abgelehnt",
  });

  const people = query.data ?? [];
  const requests = people.filter((p) => p.paypalRequest);
  const titleOf = (listId: string) => lists.find((l) => l.listId === listId)?.title || "Liste";

  return (
    <>
      {requests.length > 0 && (
        <section className="mt-6">
          <h2 className="px-1 text-sm font-semibold tracking-wide text-muted-foreground uppercase">
            PayPal-Änderungen
          </h2>
          <ul className="mt-2 space-y-3">
            {requests.map((p) => (
              <li
                key={p.personId}
                className="min-w-0 rounded-3xl border border-primary bg-card p-4 shadow-card"
              >
                <p className="font-semibold break-words">{p.name} möchte den Link ändern</p>
                <p className="mt-1 text-sm break-all text-muted-foreground">
                  bisher: {p.paypalLink ? shortLink(p.paypalLink) : "keiner"}
                </p>
                <p className="text-sm font-semibold break-all">neu: {shortLink(p.paypalRequest)}</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button
                    className="h-12 rounded-2xl text-base font-semibold"
                    onClick={() => resolve.mutate({ person: p, approve: true })}
                  >
                    <Check className="size-4" /> Übernehmen
                  </Button>
                  <Button
                    variant="outline"
                    className="h-12 rounded-2xl text-base font-semibold shadow-none"
                    onClick={() => resolve.mutate({ person: p, approve: false })}
                  >
                    <X className="size-4" /> Ablehnen
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Button
        className="mt-6 h-14 w-full rounded-2xl text-base font-semibold shadow-card"
        onClick={() => setEditing("new")}
      >
        <Plus className="size-5" /> Person hinzufügen
      </Button>

      {query.data ? (
        people.length === 0 ? (
          <div className="mt-6 rounded-3xl border border-dashed border-input p-8 text-center text-muted-foreground">
            Noch keine Personen. Sie erscheinen von selbst, sobald jemand etwas einträgt – oder du
            legst sie hier an.
          </div>
        ) : (
          <ul className="mt-6 space-y-3">
            {people.map((p) => (
              <li key={p.personId} className="min-w-0 rounded-3xl bg-card p-4 shadow-card">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                  <div className="min-w-0">
                    <h3 className="font-display text-xl font-bold break-words">{p.name}</h3>
                    <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
                      <Link2 className="size-4 shrink-0" />
                      <span className="truncate">
                        {p.paypalLink ? shortLink(p.paypalLink) : "Kein PayPal-Link"}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`${p.name} bearbeiten`}
                    onClick={() => setEditing(p)}
                    className="flex size-11 items-center justify-center rounded-xl text-muted-foreground active:bg-accent"
                  >
                    <Pencil className="size-5" />
                  </button>
                </div>
                {p.listIds.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {p.listIds.map((id) => {
                      const count = p.headcounts.find((h) => h.listId === id)?.count ?? 1;
                      return (
                        <span
                          key={id}
                          className="inline-flex h-7 max-w-full items-center gap-1 rounded-full bg-accent px-2.5 text-xs font-semibold text-accent-foreground"
                        >
                          <span className="truncate">{titleOf(id)}</span>
                          {count > 1 && (
                            <span
                              className="shrink-0 tabular-nums"
                              aria-label={`zahlt für ${count} Personen`}
                            >
                              · ×{count}
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )
      ) : query.isError ? (
        <div className="mt-6 rounded-3xl bg-card p-6 text-center shadow-card">
          <p className="text-muted-foreground">Die Personen konnten nicht geladen werden.</p>
          <Button className="mt-4 h-12 rounded-xl px-6 text-base" onClick={() => query.refetch()}>
            Erneut versuchen
          </Button>
        </div>
      ) : (
        <p
          className="mt-10 flex items-center justify-center gap-2 text-muted-foreground"
          role="status"
        >
          <Loader2 className="size-5 animate-spin" /> Personen werden geladen …
        </p>
      )}

      <Drawer
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        shouldScaleBackground={false}
      >
        <DrawerContent className="mx-auto max-h-[92dvh] max-w-xl rounded-t-3xl">
          <DrawerHeader className="text-left">
            <DrawerTitle className="font-display text-2xl">
              {editing === "new" ? "Person hinzufügen" : "Person bearbeiten"}
            </DrawerTitle>
            <DrawerDescription>
              Ohne Konto – erkannt wird die Person an ihrem Namen.
            </DrawerDescription>
          </DrawerHeader>
          {editing !== null && (
            <PersonForm
              key={editing === "new" ? "new" : editing.personId}
              adminKey={adminKey}
              person={editing === "new" ? null : editing}
              people={people}
              lists={lists}
              onDone={() => setEditing(null)}
            />
          )}
        </DrawerContent>
      </Drawer>
    </>
  );
}

function PersonForm({
  adminKey,
  person,
  people,
  lists,
  onDone,
}: {
  adminKey: string;
  person: Person | null;
  people: Person[];
  lists: ListInfo[];
  onDone: () => void;
}) {
  const [name, setName] = useState(person?.name ?? "");
  const [link, setLink] = useState(person?.paypalLink ?? "");
  const [listIds, setListIds] = useState<string[]>(person?.listIds ?? []);
  // How many people this person pays for, per list (e.g. 2 with a partner).
  const countBefore = (listId: string) =>
    person?.headcounts.find((h) => h.listId === listId)?.count ?? 1;
  const [counts, setCounts] = useState<Record<string, number>>(() =>
    Object.fromEntries((person?.headcounts ?? []).map((h) => [h.listId, h.count])),
  );
  const countOf = (listId: string) => counts[listId] ?? 1;
  const [confirmDelete, setConfirmDelete] = useState(false);

  const trimmed = name.trim();
  const linkInvalid = link.trim() !== "" && !paypalUser(link);
  const clash = people.find(
    (p) => p.personId !== person?.personId && sameName(p.name, trimmed) && trimmed !== "",
  );
  const renaming = !!person && trimmed !== "" && trimmed !== person.name;

  const save = usePeopleMutation(adminKey, {
    mutationFn: async () => {
      const actor = { adminKey, actorName: actorName() };
      const user = paypalUser(link);
      const nextLink = user ? `https://paypal.me/${user}` : "";
      let personId = person?.personId ?? "";
      let renamedEntries = 0;
      if (!person) {
        const created = await addPerson({ ...actor, name: trimmed, paypalLink: nextLink });
        personId = created.person.personId;
      } else if (renaming || nextLink !== person.paypalLink) {
        const result = await updatePerson({
          ...actor,
          personId,
          ...(renaming ? { name: trimmed } : {}),
          ...(nextLink !== person.paypalLink ? { paypalLink: nextLink } : {}),
        });
        renamedEntries = result.renamedEntries;
      }
      const before = new Set(person?.listIds ?? []);
      for (const listId of lists.map((l) => l.listId)) {
        const member = listIds.includes(listId);
        const count = countOf(listId);
        const countChanged = member && count !== (before.has(listId) ? countBefore(listId) : 1);
        if (member !== before.has(listId) || countChanged) {
          await setMembership({
            ...actor,
            personId,
            listId,
            member,
            ...(countChanged ? { headcount: count } : {}),
          });
        }
      }
      return renamedEntries;
    },
    success: (_input, renamedEntries) =>
      !person
        ? `${trimmed} hinzugefügt`
        : renaming
          ? `Umbenannt in ${trimmed} – ${Number(renamedEntries)} Einträge angepasst`
          : "Gespeichert",
  });

  const remove = usePeopleMutation(adminKey, {
    mutationFn: () =>
      deletePerson({ adminKey, actorName: actorName(), personId: person?.personId ?? "" }),
    patch: (all) => all.filter((p) => p.personId !== person?.personId),
    success: () => `${person?.name ?? "Person"} entfernt`,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!trimmed || clash || linkInvalid) return;
    save.mutate(undefined, { onSuccess: onDone });
  };

  const toggleList = (listId: string) =>
    setListIds((ids) =>
      ids.includes(listId) ? ids.filter((i) => i !== listId) : [...ids, listId],
    );

  return (
    <form
      onSubmit={submit}
      className="space-y-5 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
    >
      <div className="space-y-1.5">
        <Label htmlFor="person-name">Name</Label>
        <Input
          id="person-name"
          className={cn(fieldClass, clash && "border-destructive")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          autoComplete="off"
          required
        />
        {clash ? (
          <p className="text-sm font-medium text-destructive">
            Es gibt schon eine Person namens „{clash.name}“.
          </p>
        ) : renaming ? (
          <p className="text-sm text-muted-foreground">
            Der neue Name gilt in allen Listen – auch bei Einträgen, Ausgaben und Zahlungen.
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="person-paypal">PayPal.me-Link (optional)</Label>
        <Input
          id="person-paypal"
          className={cn(fieldClass, linkInvalid && "border-destructive")}
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="paypal.me/name"
          inputMode="url"
          autoComplete="off"
          maxLength={80}
        />
        <p className={cn("text-sm", linkInvalid ? "text-destructive" : "text-muted-foreground")}>
          {linkInvalid ? "Bitte so eingeben: paypal.me/name" : "Gilt in allen Listen."}
        </p>
      </div>

      {lists.length > 0 && (
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">In diesen Listen</legend>
          <ul className="space-y-2 pt-1.5">
            {lists.map((l) => {
              const on = listIds.includes(l.listId);
              const date = formatDate(l.date);
              return (
                <li key={l.listId}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggleList(l.listId)}
                    className={cn(
                      "flex min-h-12 w-full min-w-0 items-center gap-3 rounded-2xl border px-3 py-2 text-left transition-colors",
                      on ? "border-primary bg-accent" : "border-border bg-card",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-md border",
                        on ? "border-primary bg-primary text-primary-foreground" : "border-input",
                      )}
                    >
                      {on && <Check className="size-4" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">
                        {l.title || "Ohne Titel"}
                      </span>
                      {date && <span className="block text-sm text-muted-foreground">{date}</span>}
                    </span>
                  </button>
                  {on && (
                    <div className="mt-1 flex min-h-12 items-center justify-between gap-2 rounded-2xl bg-muted py-1 pr-1 pl-3">
                      <span className="min-w-0 text-sm">
                        <span className="font-semibold">Zahlt für</span>{" "}
                        <span className="text-muted-foreground">
                          {countOf(l.listId) === 1
                            ? "sich allein"
                            : `${countOf(l.listId)} Personen (z. B. mit Partner)`}
                        </span>
                      </span>
                      <Stepper
                        label={`Personen für ${trimmed || "diese Person"} in ${l.title || "dieser Liste"}`}
                        value={countOf(l.listId)}
                        min={1}
                        max={MAX_HEADCOUNT}
                        onChange={(n) => setCounts({ ...counts, [l.listId]: n })}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}

      <Button
        type="submit"
        disabled={save.isPending || !trimmed || !!clash || linkInvalid}
        className="h-14 w-full rounded-2xl text-base font-semibold"
      >
        {save.isPending && <Loader2 className="size-5 animate-spin" />}{" "}
        {person ? "Speichern" : "Hinzufügen"}
      </Button>

      {person && (
        <Button
          type="button"
          variant="outline"
          onClick={() => setConfirmDelete(true)}
          className="h-12 w-full rounded-2xl text-base font-semibold text-destructive shadow-none"
        >
          <Trash2 className="size-4" /> Person entfernen
        </Button>
      )}

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent className="max-w-sm rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{person?.name} entfernen?</AlertDialogTitle>
            <AlertDialogDescription>
              Profil, PayPal-Link und Listen-Zuordnung verschwinden. Einträge, Ausgaben und
              Zahlungen unter dem Namen bleiben. Trägt die Person wieder etwas ein, ist sie wieder
              da.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="h-12 rounded-xl text-base">Abbrechen</AlertDialogCancel>
            <AlertDialogAction
              className="h-12 rounded-xl bg-destructive text-base text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                remove.mutate(undefined);
                onDone();
              }}
            >
              Entfernen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}

/** "Einladung kopieren": first who it is for – the whole group or one person. */
export function InviteDrawer({
  adminKey,
  list,
  onClose,
}: {
  adminKey: string;
  list: ListInfo | null;
  onClose: () => void;
}) {
  return (
    <Drawer open={!!list} onOpenChange={(o) => !o && onClose()} shouldScaleBackground={false}>
      <DrawerContent className="mx-auto max-h-[92dvh] max-w-xl rounded-t-3xl">
        <DrawerHeader className="text-left">
          <DrawerTitle className="font-display text-2xl">Einladung kopieren</DrawerTitle>
          <DrawerDescription>{list?.title || "Liste"} – für wen ist sie?</DrawerDescription>
        </DrawerHeader>
        {list && (
          <InviteChoice key={list.listId} adminKey={adminKey} list={list} onDone={onClose} />
        )}
      </DrawerContent>
    </Drawer>
  );
}

function InviteChoice({
  adminKey,
  list,
  onDone,
}: {
  adminKey: string;
  list: ListInfo;
  onDone: () => void;
}) {
  const [forPerson, setForPerson] = useState(false);
  const [name, setName] = useState("");
  const people = usePeople(adminKey).data ?? [];
  const members = people.filter((p) => p.listIds.includes(list.listId)).map((p) => p.name);
  const others = people.filter((p) => !p.listIds.includes(list.listId)).map((p) => p.name);

  // The invited person belongs to the list from now on (created if new).
  const join = usePeopleMutation(adminKey, {
    mutationFn: (personName: string) =>
      addPerson({ adminKey, actorName: actorName(), name: personName, listId: list.listId }),
  });

  const copy = async (personName: string) => {
    const url = inviteUrl(window.location.origin, list.listId, personName);
    const ok = await copyText(inviteText(list.title, list.date, url, personName));
    if (!ok) {
      toast.error("Kopieren hat nicht geklappt");
      return;
    }
    toast.success(
      personName
        ? `Einladung für ${personName} kopiert – jetzt in WhatsApp einfügen`
        : "Einladung kopiert – jetzt in WhatsApp einfügen",
    );
    if (personName && !members.some((m) => sameName(m, personName))) join.mutate(personName);
    onDone();
  };

  const option =
    "flex w-full min-w-0 items-center gap-3 rounded-2xl border border-border bg-card p-4 text-left transition-colors active:bg-accent";

  if (!forPerson) {
    return (
      <div className="space-y-3 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <button type="button" className={option} onClick={() => void copy("")}>
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            <Users className="size-5" />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold">Für die ganze Gruppe</span>
            <span className="block text-sm text-muted-foreground">
              Ein Link für alle, z. B. für den Gruppenchat
            </span>
          </span>
        </button>
        <button type="button" className={option} onClick={() => setForPerson(true)}>
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            <User className="size-5" />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold">Für eine Person</span>
            <span className="block text-sm text-muted-foreground">
              Ihr Name ist beim Öffnen schon eingetragen
            </span>
          </span>
        </button>
      </div>
    );
  }

  const trimmed = name.trim();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (trimmed) void copy(trimmed);
      }}
      className="space-y-5 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
    >
      <NamePicker
        id="invite-name"
        label="Für wen?"
        value={name}
        onChange={setName}
        names={[...members, ...others]}
      />
      <p className="text-sm text-muted-foreground">
        Die Person wird zur Liste hinzugefügt. Leitet sie den Link weiter, kann man den Namen beim
        Öffnen noch ändern.
      </p>
      <Button
        type="submit"
        disabled={!trimmed}
        className="h-14 w-full rounded-2xl text-base font-semibold"
      >
        Persönliche Einladung kopieren
      </Button>
      <button
        type="button"
        onClick={() => setForPerson(false)}
        className="h-10 w-full rounded-lg text-sm font-semibold text-muted-foreground"
      >
        Zurück
      </button>
    </form>
  );
}
