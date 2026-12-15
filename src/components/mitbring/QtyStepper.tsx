import { Minus, Plus } from "lucide-react";

type Props = {
  id?: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
};

export function QtyStepper({ id, value, min = 1, max = 99, onChange }: Props) {
  const clamp = (n: number) => Math.max(min, Math.min(max, n));
  const btn =
    "flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground transition-colors active:bg-accent disabled:opacity-40";
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        className={btn}
        aria-label="Weniger"
        disabled={value <= min}
        onClick={() => onChange(clamp(value - 1))}
      >
        <Minus className="size-5" />
      </button>
      <output
        id={id}
        className="min-w-10 text-center font-display text-2xl font-semibold tabular-nums"
      >
        {value}
      </output>
      <button
        type="button"
        className={btn}
        aria-label="Mehr"
        disabled={value >= max}
        onClick={() => onChange(clamp(value + 1))}
      >
        <Plus className="size-5" />
      </button>
    </div>
  );
}
