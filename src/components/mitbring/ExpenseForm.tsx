import { Minus, Plus, UserPlus, Users } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import { EuroInput, NamePicker, Segmented } from "@/components/mitbring/fields";
import { fieldClass } from "@/components/mitbring/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Expense, ExpenseInput, Headcount, SplitType } from "@/lib/mitbring-api";
import {
  centsToInput,
  computeSplits,
  formatEuro,
  headcountOf,
  MAX_SHARES,
  parseEuro,
  todayIso,
  type SplitEntry,
} from "@/lib/split-logic";
import { cn } from "@/lib/utils";

/** What "Meine" hands over when a bought item's costs go to PackSplit. */
export type ExpenseDraft = {
  title: string;
  paidBy: string;
  linkedItemId: string;
  linkedClaimId: string;
};
export type ExpenseSubmit = ExpenseInput & { linkedItemId: string; linkedClaimId: string };
export type LinkOption = { itemId: string; claimId: string; label: string };

const OTHER = "other";
const SPLIT_OPTIONS = [
  { value: "equal", label: "Gleich" },
  { value: "exact", label: "Exakt" },
  { value: "shares", label: "Anteile" },
] as const;

const PRICE_OPTIONS = [
  { value: "total", label: "Gesamtbetrag" },
  { value: "unit", label: "Pro Stück" },
] as const;

const k = (name: string) => name.trim().toLocaleLowerCase("de");

/** A name, with "×2" when the person pays for more than themselves. */
function PersonName({ name, count }: { name: string; count: number }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="min-w-0 truncate font-semibold">{name}</span>
      {count > 1 && (
        <span
          className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground tabular-nums"
          title={`zahlt für ${count} Personen`}
        >
          ×{count}
          <span className="sr-only"> – zahlt für {count} Personen</span>
        </span>
      )}
    </span>
  );
}

export function ExpenseForm({
  initial,
  draft,
  names,
  headcounts,
  me,
  isAdmin,
  linkOptions,
  onSubmit,
}: {
  /** Set when editing an existing expense. */
  initial?: Expense;
  draft?: ExpenseDraft | null;
  names: string[];
  /** Who pays for more than themselves here; their default share is that number. */
  headcounts: Headcount[];
  me: string;
  /** Only the admin may enter what someone else paid; guests always pay themselves. */
  isAdmin: boolean;
  /** The guest's own list items to link; null hides "Wofür" (PackSplit only, or editing). */
  linkOptions: LinkOption[] | null;
  onSubmit: (input: ExpenseSubmit) => void;
}) {
  const draftOption = draft?.linkedClaimId ? `${draft.linkedItemId}|${draft.linkedClaimId}` : null;
  const options = useMemo(() => {
    const list = linkOptions ?? [];
    // The item handed over from "Meine" is offered even if the list changed meanwhile.
    if (draft?.linkedClaimId && !list.some((o) => o.claimId === draft.linkedClaimId)) {
      return [
        ...list,
        { itemId: draft.linkedItemId, claimId: draft.linkedClaimId, label: draft.title },
      ];
    }
    return list;
  }, [linkOptions, draft]);

  const [forWhat, setForWhat] = useState<string>(draftOption ?? OTHER);
  const [title, setTitle] = useState(initial?.title ?? draft?.title ?? "");
  const [amountText, setAmountText] = useState(initial ? centsToInput(initial.amountCents) : "");
  const [chosenPayer, setPaidBy] = useState(initial?.paidBy ?? draft?.paidBy ?? me);
  const paidBy = isAdmin ? chosenPayer : me;
  const [date, setDate] = useState(initial?.date || todayIso());
  const [note, setNote] = useState(initial?.note ?? "");
  // Everyone who can take part: the list's names, me, and whoever is in the expense.
  const [people, setPeople] = useState<string[]>(() => {
    const seen = new Map<string, string>();
    for (const n of [me, ...(initial?.splits.map((s) => s.name) ?? []), ...names]) {
      if (n.trim() && !seen.has(k(n))) seen.set(k(n), n.trim());
    }
    return [...seen.values()];
  });
  const countOf = (name: string) => headcountOf(headcounts, name);
  const multi = people.filter((p) => countOf(p) > 1);
  // Someone pays for more than one: a new expense starts "by shares" with their number.
  const [splitType, setSplitType] = useState<SplitType>(
    initial?.splitType ?? (multi.length > 0 ? "shares" : "equal"),
  );
  const [included, setIncluded] = useState<Set<string>>(
    () => new Set((initial ? initial.splits.map((s) => s.name) : people).map(k)),
  );
  const [exactText, setExactText] = useState<Record<string, string>>(() =>
    initial?.splitType === "exact"
      ? Object.fromEntries(initial.splits.map((s) => [k(s.name), centsToInput(s.amountCents)]))
      : {},
  );
  const [shares, setShares] = useState<Record<string, number>>(() =>
    initial?.splitType === "shares"
      ? Object.fromEntries(initial.splits.map((s) => [k(s.name), s.shares ?? 1]))
      : Object.fromEntries(people.map((p) => [k(p), countOf(p)])),
  );
  const [newPerson, setNewPerson] = useState("");

  // "Pro Stück": the entered price times the count is the total; only the total is saved.
  const [priceMode, setPriceMode] = useState<"total" | "unit">("total");
  const [quantity, setQuantity] = useState(1);
  const entered = parseEuro(amountText);
  const amount = priceMode === "unit" ? (entered ?? 0) * quantity : (entered ?? 0);
  const amountInvalid = amountText.trim() !== "" && entered === null;

  const entries: SplitEntry[] =
    splitType === "equal"
      ? people.filter((p) => included.has(k(p))).map((name) => ({ name }))
      : splitType === "shares"
        ? people.map((name) => ({ name, shares: shares[k(name)] ?? 0 }))
        : people.map((name) => ({
            name,
            amountCents: parseEuro(exactText[k(name)] ?? "") ?? 0,
          }));
  const result = computeSplits(splitType, amount, entries);
  const partOf = new Map(result.splits.map((s) => [k(s.name), s.amountCents]));

  const addPerson = () => {
    const n = newPerson.trim();
    if (!n) return;
    if (!people.some((p) => k(p) === k(n))) setPeople([...people, n]);
    setIncluded(new Set([...included, k(n)]));
    setShares({ ...shares, [k(n)]: shares[k(n)] || countOf(n) });
    setNewPerson("");
  };

  const pickFor = (value: string) => {
    setForWhat(value);
    const option = options.find((o) => `${o.itemId}|${o.claimId}` === value);
    if (option) setTitle(option.label);
  };

  const linked = options.find((o) => `${o.itemId}|${o.claimId}` === forWhat);
  const valid = !!title.trim() && !!paidBy.trim() && amount > 0 && !result.error;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onSubmit({
      title: title.trim(),
      amountCents: amount,
      paidBy: paidBy.trim(),
      splitType,
      splits: result.splits,
      date,
      note: note.trim(),
      linkedItemId: linked?.itemId ?? "",
      linkedClaimId: linked?.claimId ?? "",
    });
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-5 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
    >
      {linkOptions && (options.length > 0 || draftOption) && (
        <div className="space-y-1.5">
          <Label htmlFor="expense-for">Wofür?</Label>
          <select
            id="expense-for"
            value={forWhat}
            onChange={(e) => pickFor(e.target.value)}
            className={cn(fieldClass, "w-full border border-input px-3")}
          >
            {options.map((o) => (
              <option key={o.claimId} value={`${o.itemId}|${o.claimId}`}>
                Listenartikel: {o.label}
              </option>
            ))}
            <option value={OTHER}>Sonstiges / Weiteres</option>
          </select>
          {linked && (
            <p className="text-sm text-muted-foreground">
              Der Artikel wird unter „Meine“ als besorgt abgehakt.
            </p>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="expense-title">Beschreibung</Label>
        <Input
          id="expense-title"
          className={fieldClass}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="z. B. Getränke, Pfand, Deko"
          maxLength={80}
          required
        />
      </div>

      <div className="space-y-1.5">
        <Segmented
          label="Art des Betrags"
          options={PRICE_OPTIONS}
          value={priceMode}
          onChange={setPriceMode}
        />
        <Label htmlFor="expense-amount">
          {priceMode === "unit" ? "Preis pro Stück" : "Gesamtbetrag"}
        </Label>
        <EuroInput
          id="expense-amount"
          value={amountText}
          onChange={setAmountText}
          invalid={amountInvalid}
          required
        />
        {amountInvalid && (
          <p className="text-sm text-destructive">Bitte als Betrag eingeben, z. B. 12,50</p>
        )}
        {priceMode === "unit" && (
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-muted py-1 pr-1 pl-3">
            <span className="font-medium">Anzahl</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Weniger Stück"
                disabled={quantity <= 1}
                onClick={() => setQuantity(Math.max(1, quantity - 1))}
                className="flex size-10 items-center justify-center rounded-xl bg-card active:bg-accent disabled:opacity-40"
              >
                <Minus className="size-4" />
              </button>
              <output className="w-8 text-center font-display text-lg font-semibold tabular-nums">
                {quantity}
              </output>
              <button
                type="button"
                aria-label="Mehr Stück"
                disabled={quantity >= 999}
                onClick={() => setQuantity(Math.min(999, quantity + 1))}
                className="flex size-10 items-center justify-center rounded-xl bg-card active:bg-accent disabled:opacity-40"
              >
                <Plus className="size-4" />
              </button>
            </div>
          </div>
        )}
        {priceMode === "unit" && amount > 0 && (
          <p className="text-sm text-muted-foreground">
            {quantity} × {formatEuro(entered ?? 0)} = <strong>{formatEuro(amount)}</strong> gesamt
          </p>
        )}
      </div>

      {isAdmin ? (
        <NamePicker
          id="expense-paid-by"
          label="Bezahlt von"
          value={paidBy}
          onChange={setPaidBy}
          names={people}
        />
      ) : (
        <div className="space-y-1">
          <span className="text-sm font-medium">Bezahlt von</span>
          {me ? (
            <p className="flex h-12 items-center rounded-xl bg-muted px-3 font-semibold">
              {me} <span className="ml-1 font-normal text-muted-foreground">(du)</span>
            </p>
          ) : (
            <p className="text-sm font-medium text-destructive">
              Bitte trag oben zuerst deinen Namen ein.
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            Du trägst ein, was du selbst bezahlt hast.
          </p>
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="expense-date">Datum</Label>
        <Input
          id="expense-date"
          type="date"
          className={fieldClass}
          value={date}
          onChange={(e) => setDate(e.target.value)}
          required
        />
      </div>

      <fieldset className="space-y-3">
        <legend className="mb-1.5 text-sm font-medium">Aufteilen</legend>
        <Segmented
          label="Art der Aufteilung"
          options={SPLIT_OPTIONS}
          value={splitType}
          onChange={setSplitType}
        />
        <p className="text-sm text-muted-foreground">
          {splitType === "equal"
            ? "Alle Ausgewählten zahlen gleich viel."
            : splitType === "exact"
              ? "Trag für jede Person den genauen Betrag ein."
              : "Mehr Anteile zahlen mehr – z. B. 2 für ein Paar, 0 für „nicht dabei“."}
        </p>
        {multi.length > 0 && (
          <p className="flex items-start gap-2 rounded-2xl bg-accent px-3 py-2 text-sm text-accent-foreground">
            <Users className="mt-0.5 size-4 shrink-0" />
            <span>
              {multi.map((p) => `${p} zahlt für ${countOf(p)}`).join(", ")}
              {splitType === "shares"
                ? " – ist schon bei den Anteilen eingestellt."
                : splitType === "equal"
                  ? ". Bei „Gleich“ zählt jede Person nur einfach – dafür „Anteile“ wählen."
                  : "."}
            </span>
          </p>
        )}

        <ul className="space-y-1.5">
          {people.map((p) => {
            const part = partOf.get(k(p));
            return (
              <li
                key={k(p)}
                className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-2xl bg-muted py-1 pr-1 pl-3"
              >
                {splitType === "equal" ? (
                  <label className="flex min-h-11 min-w-0 cursor-pointer items-center gap-3">
                    <Checkbox
                      checked={included.has(k(p))}
                      onCheckedChange={(v) => {
                        const next = new Set(included);
                        if (v === true) next.add(k(p));
                        else next.delete(k(p));
                        setIncluded(next);
                      }}
                      className="size-6 rounded-md"
                    />
                    <PersonName name={p} count={countOf(p)} />
                  </label>
                ) : (
                  <PersonName name={p} count={countOf(p)} />
                )}

                {splitType === "exact" ? (
                  <EuroInput
                    id={`exact-${k(p)}`}
                    aria-label={`Betrag für ${p}`}
                    className="w-32"
                    value={exactText[k(p)] ?? ""}
                    onChange={(text) => setExactText({ ...exactText, [k(p)]: text })}
                    invalid={
                      (exactText[k(p)] ?? "").trim() !== "" &&
                      parseEuro(exactText[k(p)] ?? "") === null
                    }
                  />
                ) : splitType === "shares" ? (
                  <div className="flex items-center gap-1">
                    <span className="mr-1 text-sm text-muted-foreground tabular-nums">
                      {part !== undefined && amount > 0 ? formatEuro(part) : ""}
                    </span>
                    <button
                      type="button"
                      aria-label={`Weniger Anteile für ${p}`}
                      disabled={(shares[k(p)] ?? 0) <= 0}
                      onClick={() =>
                        setShares({ ...shares, [k(p)]: Math.max(0, (shares[k(p)] ?? 0) - 1) })
                      }
                      className="flex size-10 items-center justify-center rounded-xl bg-card active:bg-accent disabled:opacity-40"
                    >
                      <Minus className="size-4" />
                    </button>
                    <output className="w-7 text-center font-display text-lg font-semibold tabular-nums">
                      {shares[k(p)] ?? 0}
                    </output>
                    <button
                      type="button"
                      aria-label={`Mehr Anteile für ${p}`}
                      disabled={(shares[k(p)] ?? 0) >= MAX_SHARES}
                      onClick={() =>
                        setShares({
                          ...shares,
                          [k(p)]: Math.min(MAX_SHARES, (shares[k(p)] ?? 0) + 1),
                        })
                      }
                      className="flex size-10 items-center justify-center rounded-xl bg-card active:bg-accent disabled:opacity-40"
                    >
                      <Plus className="size-4" />
                    </button>
                  </div>
                ) : (
                  <span className="pr-2 text-sm text-muted-foreground tabular-nums">
                    {part !== undefined && amount > 0 ? formatEuro(part) : ""}
                  </span>
                )}
              </li>
            );
          })}
        </ul>

        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <Input
            aria-label="Weitere Person"
            className={fieldClass}
            value={newPerson}
            onChange={(e) => setNewPerson(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addPerson();
              }
            }}
            placeholder="Weitere Person"
            maxLength={60}
          />
          <Button
            type="button"
            variant="outline"
            className="h-12 rounded-xl px-4 shadow-none"
            onClick={addPerson}
            disabled={!newPerson.trim()}
          >
            <UserPlus className="size-4" /> Dazu
          </Button>
        </div>

        {amount > 0 && result.error && (
          <p role="status" className="text-sm font-medium text-destructive">
            {result.error}
          </p>
        )}
      </fieldset>

      <div className="space-y-1.5">
        <Label htmlFor="expense-note">Notiz (optional)</Label>
        <Input
          id="expense-note"
          className={fieldClass}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="z. B. Kassenbon liegt bei Anna"
          maxLength={200}
        />
      </div>

      <Button
        type="submit"
        disabled={!valid}
        className="h-14 w-full rounded-2xl text-base font-semibold"
      >
        {initial ? "Änderung speichern" : "Ausgabe speichern"}
      </Button>
    </form>
  );
}
