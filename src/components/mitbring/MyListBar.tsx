import { Copy, Download } from "lucide-react";
import { useState, type FormEvent } from "react";

import { fieldClass } from "@/components/mitbring/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = {
  name: string;
  count: number;
  onName: (name: string) => void;
  onCopy: () => void;
  onDownload: () => void;
};

/** Shown in the "Meine" tab: who you are, and the shopping-list export. */
export function MyListBar({ name, count, onName, onCopy, onDownload }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onName(trimmed);
    setEditing(false);
  };

  return (
    <section className="mt-3 min-w-0 rounded-3xl bg-card p-4 shadow-card">
      {!name || editing ? (
        <form onSubmit={submit} className="space-y-1.5">
          <Label htmlFor="my-name">Dein Name</Label>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <Input
              id="my-name"
              className={fieldClass}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              autoComplete="given-name"
              maxLength={60}
              required
            />
            <Button type="submit" className="h-12 rounded-xl px-4 text-base font-semibold">
              Speichern
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            Unter diesem Namen findest du hier deine Einträge.
          </p>
        </form>
      ) : (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <p className="min-w-0 break-words">
              Einträge von <span className="font-semibold">{name}</span>
            </p>
            <button
              type="button"
              onClick={() => {
                setDraft(name);
                setEditing(true);
              }}
              className="h-11 rounded-xl px-3 text-sm font-semibold text-brand active:bg-accent"
            >
              Ändern
            </button>
          </div>
          {count > 0 && (
            <p className="mt-1 text-sm text-muted-foreground">Hak ab, was du schon besorgt hast.</p>
          )}
          <div className="mt-2 flex min-w-0 flex-wrap gap-2">
            <Button
              disabled={count === 0}
              onClick={onCopy}
              className="h-12 max-w-full min-w-0 flex-[1_1_13rem] rounded-2xl px-3 text-base font-semibold"
            >
              <Copy className="size-4" /> <span className="truncate">Einkaufsliste kopieren</span>
            </Button>
            <Button
              variant="outline"
              disabled={count === 0}
              onClick={onDownload}
              className="h-12 max-w-full min-w-0 flex-[1_1_7rem] rounded-2xl px-3 text-base font-semibold shadow-none"
            >
              <Download className="size-4" /> Als .txt
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
