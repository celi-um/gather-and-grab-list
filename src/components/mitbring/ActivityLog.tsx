import { useQuery } from "@tanstack/react-query";
import { Loader2, RefreshCw, Search } from "lucide-react";
import { useState } from "react";

import { fieldClass } from "@/components/mitbring/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { actionLabel, filterLogs, formatTimestamp } from "@/lib/list-logic";
import { ApiError, fetchActivityLog, type ListInfo } from "@/lib/mitbring-api";
import { cn } from "@/lib/utils";

export function ActivityLog({ adminKey, lists }: { adminKey: string; lists: ListInfo[] }) {
  const [listId, setListId] = useState("");
  const [search, setSearch] = useState("");
  const query = useQuery({
    queryKey: ["activityLog", adminKey, listId],
    queryFn: () => fetchActivityLog(adminKey, listId),
    retry: (count, error) => !(error instanceof ApiError) && count < 2,
  });
  const logs = filterLogs(query.data ?? [], search);

  return (
    <section className="mt-6 min-w-0" aria-label="Verlauf">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          aria-label="Nach Name oder Artikel suchen"
          placeholder="Name oder Artikel suchen"
          className={cn(fieldClass, "pl-10")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <select
          aria-label="Nach Liste filtern"
          value={listId}
          onChange={(e) => setListId(e.target.value)}
          className="h-12 min-w-0 rounded-xl border border-input bg-card px-3 text-base"
        >
          <option value="">Alle Listen</option>
          {lists.map((l) => (
            <option key={l.listId} value={l.listId}>
              {l.title || "Ohne Titel"}
            </option>
          ))}
        </select>
        <Button
          variant="outline"
          disabled={query.isFetching}
          onClick={() => query.refetch()}
          className="h-12 rounded-xl px-3 text-base font-semibold shadow-none"
        >
          <RefreshCw className={cn("size-4", query.isFetching && "animate-spin")} /> Aktualisieren
        </Button>
      </div>

      {query.data ? (
        logs.length === 0 ? (
          <div className="mt-4 rounded-3xl border border-dashed border-input p-8 text-center text-muted-foreground">
            {query.data.length === 0
              ? "Noch keine Einträge im Verlauf."
              : "Keine Einträge passen zu deiner Suche."}
          </div>
        ) : (
          <ul className="mt-4 space-y-2">
            {logs.map((log, n) => (
              <li
                key={`${log.timestamp}-${n}`}
                className="min-w-0 rounded-2xl bg-card p-4 shadow-card"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="inline-flex h-7 items-center rounded-full bg-accent px-3 text-sm font-semibold text-accent-foreground">
                    {actionLabel(log.action)}
                  </span>
                  <time className="text-sm text-muted-foreground tabular-nums">
                    {formatTimestamp(log.timestamp)}
                  </time>
                </div>
                <p className="mt-2 break-words">
                  <span className="font-semibold">{log.actorName || "Unbekannt"}</span>
                  {log.isAdmin && (
                    <span className="ml-1.5 inline-flex h-6 items-center rounded-full bg-primary px-2 align-middle text-xs font-semibold text-primary-foreground">
                      Admin
                    </span>
                  )}
                  {log.listTitle && (
                    <span className="text-muted-foreground"> · {log.listTitle}</span>
                  )}
                </p>
                {log.details && (
                  <p className="mt-1 break-words text-muted-foreground">{log.details}</p>
                )}
              </li>
            ))}
          </ul>
        )
      ) : query.isError ? (
        <div className="mt-4 rounded-3xl bg-card p-6 text-center shadow-card">
          <p className="text-muted-foreground">
            {query.error instanceof ApiError
              ? query.error.message
              : "Der Verlauf konnte nicht geladen werden."}
          </p>
        </div>
      ) : (
        <p
          className="mt-10 flex items-center justify-center gap-2 text-muted-foreground"
          role="status"
        >
          <Loader2 className="size-5 animate-spin" /> Verlauf wird geladen …
        </p>
      )}
    </section>
  );
}
