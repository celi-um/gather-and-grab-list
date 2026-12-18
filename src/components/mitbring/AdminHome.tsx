import { useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  CalendarDays,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Plus,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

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
import { formatDate } from "@/lib/list-logic";
import { InviteDrawer, PeopleTab } from "@/components/mitbring/People";
import {
  ApiError,
  createList,
  fetchAdminLists,
  updateListMode,
  verifyAdmin,
  type ListInfo,
  type ListMode,
} from "@/lib/mitbring-api";
import { MODE_LABELS } from "@/lib/split-logic";
import { ActivityLog } from "@/components/mitbring/ActivityLog";
import { Segmented } from "@/components/mitbring/fields";
import { errorText, fieldClass } from "@/components/mitbring/shared";
import { ThemeToggle } from "@/components/mitbring/ThemeToggle";
import {
  ADMIN_KEY_STORAGE,
  ADMIN_LISTS_CACHE,
  ADMIN_TAB_STORAGE,
  NAME_STORAGE,
  clearCache,
  readCache,
  readSession,
  readStored,
  writeCache,
  writeSession,
  writeStored,
} from "@/lib/storage";
import { cn } from "@/lib/utils";

type AdminTab = "lists" | "people" | "log";
const ADMIN_TABS = [
  { label: "Listen", value: "lists" },
  { label: "Personen", value: "people" },
  { label: "Verlauf", value: "log" },
] as const;
const isAdminTab = (v: string | null): v is AdminTab => ADMIN_TABS.some((t) => t.value === v);

const MODE_OPTIONS = [
  { value: "both", label: "Beides" },
  { value: "potluck", label: "Liste" },
  { value: "splitwise", label: "PackSplit" },
] as const;

export function AdminHome() {
  // undefined: storage not read yet; null: signed out.
  const [adminKey, setAdminKey] = useState<string | null | undefined>(undefined);
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    setAdminKey(readStored(ADMIN_KEY_STORAGE));
  }, []);

  const signOut = (message: string | null) => {
    writeStored(ADMIN_KEY_STORAGE, null);
    // The list titles stay on this device only while signed in.
    clearCache(ADMIN_LISTS_CACHE);
    setAdminKey(null);
    setLoginError(message);
  };

  return (
    <main className="mx-auto min-h-dvh max-w-xl overflow-x-hidden px-4 pt-8 pb-16">
      {adminKey === undefined ? null : adminKey === null ? (
        <Login
          error={loginError}
          onSuccess={(key) => {
            writeStored(ADMIN_KEY_STORAGE, key);
            setLoginError(null);
            setAdminKey(key);
          }}
        />
      ) : (
        <Overview adminKey={adminKey} onSignOut={signOut} />
      )}
    </main>
  );
}

function Login({ error, onSuccess }: { error: string | null; onSuccess: (key: string) => void }) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  // The script checks the password; the app never knows the right one.
  const login = useMutation({
    mutationFn: (key: string) => verifyAdmin(key),
    onSuccess: (_data, key) => onSuccess(key),
  });
  const message = login.isError
    ? login.error instanceof ApiError
      ? "Das Passwort stimmt leider nicht."
      : "Keine Verbindung. Bitte versuch es noch einmal."
    : error;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (password) login.mutate(password);
  };

  return (
    <div className="flex min-h-[70dvh] flex-col justify-center">
      <div className="rounded-3xl bg-card p-6 shadow-card">
        <div className="flex items-start justify-between gap-3">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
            <Lock className="size-6" />
          </div>
          <ThemeToggle />
        </div>
        <h1 className="mt-4 font-display text-3xl font-extrabold">PackIn</h1>
        <p className="mt-1 text-muted-foreground">
          Hier verwaltest du deine Listen. Gäste brauchen kein Passwort – sie nutzen einfach ihren
          Einladungs-Link.
        </p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="admin-password">Admin-Passwort</Label>
            <div className="relative">
              <Input
                id="admin-password"
                type={showPassword ? "text" : "password"}
                className={cn(fieldClass, "pr-12")}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Passwort verbergen" : "Passwort anzeigen"}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {showPassword ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
              </button>
            </div>
          </div>
          {message && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {message}
            </p>
          )}
          <Button
            type="submit"
            disabled={login.isPending || !password}
            className="h-14 w-full rounded-2xl text-base font-semibold"
          >
            {login.isPending && <Loader2 className="size-5 animate-spin" />} Anmelden
          </Button>
        </form>
      </div>
    </div>
  );
}

function Overview({
  adminKey,
  onSignOut,
}: {
  adminKey: string;
  onSignOut: (message: string | null) => void;
}) {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [tab, setTabState] = useState<AdminTab>("lists");
  const queryKey = ["adminLists", adminKey];

  useEffect(() => {
    // The tab picked before a reload, in this browser tab only.
    const stored = readSession(ADMIN_TAB_STORAGE);
    if (isAdminTab(stored)) setTabState(stored);
    // Stale-while-revalidate: the lists from the last visit show at once.
    const key = ["adminLists", adminKey];
    if (queryClient.getQueryData(key)) return;
    const cached = readCache<ListInfo[]>(ADMIN_LISTS_CACHE);
    if (cached) queryClient.setQueryData(key, cached.data, { updatedAt: cached.savedAt });
  }, [adminKey, queryClient]);

  const setTab = (next: AdminTab) => {
    setTabState(next);
    writeSession(ADMIN_TAB_STORAGE, next);
  };

  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const lists = await fetchAdminLists(adminKey);
      writeCache(ADMIN_LISTS_CACHE, lists);
      return lists;
    },
    retry: (count, error) => !(error instanceof ApiError) && count < 2,
  });

  // The stored password no longer works: back to the password screen.
  const rejected = query.error instanceof ApiError;
  useEffect(() => {
    if (rejected) onSignOut("Das gespeicherte Passwort stimmt nicht mehr. Bitte gib es neu ein.");
  }, [rejected, onSignOut]);

  // Shown at once; on error the list goes back and the reload puts it right.
  const changeMode = useMutation({
    mutationFn: (input: { listId: string; mode: ListMode }) =>
      updateListMode({ adminKey, ...input, actorName: readStored(NAME_STORAGE) ?? "" }),
    onMutate: async ({ listId, mode }) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<ListInfo[]>(queryKey);
      queryClient.setQueryData<ListInfo[]>(queryKey, (old) =>
        old?.map((l) => (l.listId === listId ? { ...l, mode } : l)),
      );
      return { previous };
    },
    onError: (e, _input, context) => {
      if (context?.previous) queryClient.setQueryData(queryKey, context.previous);
      toast.error(errorText(e));
    },
    onSuccess: (_data, { mode }) => toast.success(`Modus: ${MODE_LABELS[mode]}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  const [inviteFor, setInviteFor] = useState<ListInfo | null>(null);

  return (
    <>
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-wide text-brand uppercase">Admin-Bereich</p>
          <h1 className="mt-1 font-display text-4xl font-extrabold break-words">Meine Listen</h1>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label="Abmelden"
            onClick={() => onSignOut(null)}
            className="flex size-11 items-center justify-center rounded-xl text-muted-foreground transition-colors active:bg-accent"
          >
            <LogOut className="size-5" />
          </button>
          <ThemeToggle />
        </div>
      </header>

      <div className="mt-5 grid grid-cols-3 gap-1 rounded-2xl bg-secondary p-1">
        {ADMIN_TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            aria-pressed={tab === t.value}
            onClick={() => setTab(t.value)}
            className={cn(
              "h-11 rounded-xl text-base font-semibold transition-colors",
              tab === t.value ? "bg-card shadow-sm" : "text-muted-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "log" ? (
        <ActivityLog adminKey={adminKey} lists={query.data ?? []} />
      ) : tab === "people" ? (
        <PeopleTab adminKey={adminKey} lists={query.data ?? []} />
      ) : (
        <ListsTab
          query={query}
          rejected={rejected}
          onCreate={() => setCreateOpen(true)}
          onCopy={setInviteFor}
          onMode={(listId, mode) => changeMode.mutate({ listId, mode })}
        />
      )}

      <InviteDrawer adminKey={adminKey} list={inviteFor} onClose={() => setInviteFor(null)} />

      <Drawer open={createOpen} onOpenChange={setCreateOpen} shouldScaleBackground={false}>
        <DrawerContent className="mx-auto max-h-[92dvh] max-w-xl rounded-t-3xl">
          <DrawerHeader className="text-left">
            <DrawerTitle className="font-display text-2xl">Neue Liste</DrawerTitle>
            <DrawerDescription>z. B. Silvester oder Geburtstag</DrawerDescription>
          </DrawerHeader>
          <CreateForm
            adminKey={adminKey}
            onDone={async () => {
              setCreateOpen(false);
              await queryClient.invalidateQueries({ queryKey });
            }}
          />
        </DrawerContent>
      </Drawer>
    </>
  );
}

function ListsTab({
  query,
  rejected,
  onCreate,
  onCopy,
  onMode,
}: {
  query: UseQueryResult<ListInfo[]>;
  rejected: boolean;
  onCreate: () => void;
  onCopy: (list: ListInfo) => void;
  onMode: (listId: string, mode: ListMode) => void;
}) {
  return (
    <>
      <Button
        className="mt-6 h-14 w-full rounded-2xl text-base font-semibold shadow-card"
        onClick={onCreate}
      >
        <Plus className="size-5" /> Neue Liste anlegen
      </Button>

      {query.data ? (
        query.data.length === 0 ? (
          <div className="mt-6 rounded-3xl border border-dashed border-input p-8 text-center text-muted-foreground">
            Du hast noch keine Liste. Leg gleich die erste an!
          </div>
        ) : (
          <ul className="mt-6 space-y-3">
            {query.data.map((list) => {
              const date = formatDate(list.date);
              return (
                <li key={list.listId} className="min-w-0 rounded-3xl bg-card p-4 shadow-card">
                  <h2 className="font-display text-2xl leading-snug font-bold break-words">
                    {list.title || "Ohne Titel"}
                  </h2>
                  {(date || list.financeStatus === "settled") && (
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                      {date && (
                        <span className="inline-flex items-center gap-1.5">
                          <CalendarDays className="size-4" /> {date}
                        </span>
                      )}
                      {list.financeStatus === "settled" && list.mode !== "potluck" && (
                        <span className="inline-flex h-6 items-center rounded-full bg-done px-2 text-xs font-semibold text-done-foreground">
                          abgerechnet
                        </span>
                      )}
                    </p>
                  )}
                  <Segmented
                    className="mt-3"
                    label={`Modus von ${list.title || "Liste"}`}
                    options={MODE_OPTIONS}
                    value={list.mode}
                    onChange={(mode) => mode !== list.mode && onMode(list.listId, mode)}
                  />
                  <div className="mt-3 flex min-w-0 flex-wrap gap-2">
                    <Button
                      className="h-12 max-w-full min-w-0 flex-[1_1_12rem] rounded-2xl bg-accent px-3 text-base font-semibold text-accent-foreground shadow-none hover:bg-accent/80"
                      onClick={() => onCopy(list)}
                    >
                      <Copy className="size-4" />{" "}
                      <span className="truncate">Einladung kopieren</span>
                    </Button>
                    <Button
                      asChild
                      variant="outline"
                      className="h-12 max-w-full min-w-0 flex-[1_1_7rem] rounded-2xl px-3 text-base font-semibold shadow-none"
                    >
                      <Link to="/" search={{ list: list.listId }}>
                        <ExternalLink className="size-4" /> Öffnen
                      </Link>
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : query.isError && !rejected ? (
        <div className="mt-6 rounded-3xl bg-card p-6 text-center shadow-card">
          <p className="text-muted-foreground">Die Listen konnten nicht geladen werden.</p>
          <Button className="mt-4 h-12 rounded-xl px-6 text-base" onClick={() => query.refetch()}>
            Erneut versuchen
          </Button>
        </div>
      ) : (
        <p
          className="mt-10 flex items-center justify-center gap-2 text-muted-foreground"
          role="status"
        >
          <Loader2 className="size-5 animate-spin" /> Listen werden geladen …
        </p>
      )}
    </>
  );
}

function CreateForm({ adminKey, onDone }: { adminKey: string; onDone: () => Promise<void> }) {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [mode, setMode] = useState<ListMode>("both");
  const mutation = useMutation({
    mutationFn: (input: { title: string; date: string }) =>
      createList({ adminKey, ...input, mode, actorName: readStored(NAME_STORAGE) ?? "" }),
    onSuccess: async () => {
      toast.success("Liste angelegt");
      await onDone();
    },
    onError: (e) =>
      toast.error(
        e instanceof ApiError ? e.message : "Keine Verbindung. Bitte versuch es noch einmal.",
      ),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (trimmed) mutation.mutate({ title: trimmed, date });
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-4 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
    >
      <div className="space-y-1.5">
        <Label htmlFor="list-title">Titel</Label>
        <Input
          id="list-title"
          className={fieldClass}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={80}
          required
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="list-date">Datum (optional)</Label>
        <Input
          id="list-date"
          type="date"
          className={fieldClass}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <span className="text-sm font-medium">Was soll die Liste können?</span>
        <Segmented label="Modus" options={MODE_OPTIONS} value={mode} onChange={setMode} />
        <p className="text-sm text-muted-foreground">
          {mode === "both"
            ? "Mitbringliste und PackSplit (Kosten teilen) mit Umschalter."
            : mode === "potluck"
              ? "Nur die Mitbringliste – ohne Kosten."
              : "Nur PackSplit: Ausgaben teilen und ausgleichen."}{" "}
          Später jederzeit änderbar.
        </p>
      </div>
      <Button
        type="submit"
        disabled={mutation.isPending || !title.trim()}
        className="h-14 w-full rounded-2xl text-base font-semibold"
      >
        {mutation.isPending && <Loader2 className="size-5 animate-spin" />} Liste anlegen
      </Button>
    </form>
  );
}
