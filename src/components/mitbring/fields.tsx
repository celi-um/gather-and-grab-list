import { fieldClass } from "@/components/mitbring/shared";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sameName } from "@/lib/list-logic";
import { cn } from "@/lib/utils";

/** A pill row like the list filters: one of a few options. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("grid gap-1 rounded-2xl bg-secondary p-1", className)}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex h-11 min-w-0 items-center justify-center rounded-xl px-1 text-[0.95rem] font-semibold transition-colors",
            value === o.value ? "bg-card shadow-sm" : "text-muted-foreground",
          )}
        >
          <span className="truncate">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/** A name field with the list's known names as one-tap chips below it. */
/** − n + with big touch targets. */
export function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        aria-label="Weniger"
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        className="flex size-10 items-center justify-center rounded-xl bg-card text-lg font-semibold active:bg-accent disabled:opacity-40"
      >
        −
      </button>
      <output className="w-7 text-center font-display text-lg font-semibold tabular-nums">
        {value}
      </output>
      <button
        type="button"
        aria-label="Mehr"
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        className="flex size-10 items-center justify-center rounded-xl bg-card text-lg font-semibold active:bg-accent disabled:opacity-40"
      >
        +
      </button>
    </div>
  );
}

export function NamePicker({
  id,
  label,
  value,
  onChange,
  names,
  exclude,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (name: string) => void;
  names: string[];
  /** A name not to offer, e.g. the payer when picking the recipient. */
  exclude?: string;
}) {
  const chips = names.filter((n) => !exclude || !sameName(n, exclude));
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        className={fieldClass}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        maxLength={60}
        required
      />
      {chips.length > 0 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {chips.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={sameName(n, value)}
              onClick={() => onChange(n)}
              className={cn(
                "h-10 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors",
                sameName(n, value)
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card",
              )}
            >
              {n}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Euro amount as typed ("12,50"); parse it with parseEuro. */
export function EuroInput({
  id,
  value,
  onChange,
  invalid,
  className,
  ...rest
}: {
  id: string;
  value: string;
  onChange: (text: string) => void;
  invalid?: boolean;
  className?: string;
  "aria-label"?: string;
  required?: boolean;
}) {
  return (
    <div className={cn("relative", className)}>
      <Input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        placeholder="0,00"
        className={cn(fieldClass, "pr-9 text-right tabular-nums", invalid && "border-destructive")}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={invalid || undefined}
        {...rest}
      />
      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground">
        €
      </span>
    </div>
  );
}
