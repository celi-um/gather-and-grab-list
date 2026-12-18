import { useState, type FormEvent } from "react";

import { EuroInput, NamePicker, Segmented } from "@/components/mitbring/fields";
import { fieldClass } from "@/components/mitbring/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sameName } from "@/lib/list-logic";
import type { PaymentInput, PaymentMethod } from "@/lib/mitbring-api";
import { centsToInput, parseEuro, PAYMENT_METHODS, todayIso } from "@/lib/split-logic";
import { cn } from "@/lib/utils";

const DIRECTIONS = [
  { value: "paid", label: "Ich habe gezahlt" },
  { value: "received", label: "Ich habe bekommen" },
] as const;
type Direction = (typeof DIRECTIONS)[number]["value"];

export function PaymentForm({
  initial,
  names,
  me,
  isAdmin,
  onSubmit,
}: {
  initial?: Partial<PaymentInput>;
  names: string[];
  me: string;
  /** Only the admin enters payments between others; guests always take part themselves. */
  isAdmin: boolean;
  onSubmit: (input: PaymentInput) => void;
}) {
  // Admin: both names free.
  const [adminFrom, setFromName] = useState(initial?.fromName ?? me);
  const [adminTo, setToName] = useState(initial?.toName ?? "");
  // Guest: me on one side, they pick the direction and the other person.
  const [direction, setDirection] = useState<Direction>(
    sameName(initial?.toName ?? "", me) ? "received" : "paid",
  );
  const [other, setOther] = useState(
    (sameName(initial?.toName ?? "", me) ? initial?.fromName : initial?.toName) ?? "",
  );
  const fromName = isAdmin ? adminFrom : direction === "paid" ? me : other;
  const toName = isAdmin ? adminTo : direction === "paid" ? other : me;
  const [amountText, setAmountText] = useState(
    initial?.amountCents ? centsToInput(initial.amountCents) : "",
  );
  const [method, setMethod] = useState<PaymentMethod>(initial?.method ?? "PayPal");
  const [paidAt, setPaidAt] = useState(initial?.paidAt || todayIso());
  const [note, setNote] = useState(initial?.note ?? "");

  const amount = parseEuro(amountText) ?? 0;
  const amountInvalid = amountText.trim() !== "" && parseEuro(amountText) === null;
  const samePerson = sameName(fromName, toName);
  const valid = !!fromName.trim() && !!toName.trim() && !samePerson && amount > 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onSubmit({
      fromName: fromName.trim(),
      toName: toName.trim(),
      amountCents: amount,
      method,
      paidAt,
      note: note.trim(),
    });
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-5 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
    >
      {isAdmin ? (
        <>
          <NamePicker
            id="payment-from"
            label="Wer hat gezahlt?"
            value={fromName}
            onChange={setFromName}
            names={names}
          />
          <NamePicker
            id="payment-to"
            label="An wen?"
            value={toName}
            onChange={setToName}
            names={names}
            exclude={fromName}
          />
        </>
      ) : !me ? (
        <p className="text-sm font-medium text-destructive">
          Bitte trag oben zuerst deinen Namen ein.
        </p>
      ) : (
        <>
          <Segmented
            label="Richtung"
            options={DIRECTIONS}
            value={direction}
            onChange={setDirection}
          />
          <NamePicker
            id="payment-other"
            label={direction === "paid" ? "An wen?" : "Von wem?"}
            value={other}
            onChange={setOther}
            names={names}
            exclude={me}
          />
        </>
      )}
      {samePerson && (
        <p className="text-sm font-medium text-destructive">
          Zahler und Empfänger müssen verschiedene Personen sein.
        </p>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="payment-amount">Betrag</Label>
        <EuroInput
          id="payment-amount"
          value={amountText}
          onChange={setAmountText}
          invalid={amountInvalid}
          required
        />
        {amountInvalid && (
          <p className="text-sm text-destructive">Bitte als Betrag eingeben, z. B. 12,50</p>
        )}
      </div>

      <div className="space-y-1.5">
        <span className="text-sm font-medium">Wie?</span>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Zahlungsart">
          {PAYMENT_METHODS.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={method === m}
              onClick={() => setMethod(m)}
              className={cn(
                "h-11 rounded-full border px-4 text-sm font-semibold transition-colors",
                method === m
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card",
              )}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="payment-date">Datum</Label>
        <Input
          id="payment-date"
          type="date"
          className={fieldClass}
          value={paidAt}
          onChange={(e) => setPaidAt(e.target.value)}
          required
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="payment-note">Notiz (optional)</Label>
        <Input
          id="payment-note"
          className={fieldClass}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={200}
        />
      </div>

      <Button
        type="submit"
        disabled={!valid}
        className="h-14 w-full rounded-2xl text-base font-semibold"
      >
        Zahlung speichern
      </Button>
    </form>
  );
}
