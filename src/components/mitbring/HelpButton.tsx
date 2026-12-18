import { CircleHelp } from "lucide-react";
import { useState } from "react";

import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";

import type { ListMode } from "@/lib/mitbring-api";

const NAME_STEP = {
  title: "Name speichern",
  text: "Beim ersten Eintragen gibst du deinen Namen ein – dein Handy merkt ihn sich. Ändern kannst du ihn jederzeit unter „Meine“.",
};

const SPLIT_STEPS = [
  {
    title: "Ausgaben eintragen",
    text: "In PackSplit trägst du ein, was du bezahlt hast und für wen: gleichmäßig, mit exakten Beträgen oder nach Anteilen (z. B. 2 für ein Paar). Hakst du unter „Meine“ etwas als besorgt ab, kannst du die Kosten gleich mit eintragen.",
  },
  {
    title: "Ausgleichen",
    text: "Unter „Ausgleich“ steht, wer wem wie viel zahlt – mit so wenigen Überweisungen wie möglich. Mit deinem PayPal.me-Link können dir andere direkt den richtigen Betrag schicken. Bezahltes trägst du als Zahlung ein.",
  },
  {
    title: "Abrechnen",
    text: "Hast du alle deine Ausgaben eingetragen, tippst du auf „Meine Kosten sind alle drin“. Sobald alle so weit sind, rechnet der Admin ab. Danach zählen nur noch die Ausgleichszahlungen, und du kannst die Übersicht für WhatsApp kopieren.",
  },
];

const STEPS = [
  NAME_STEP,
  {
    title: "Etwas mitbringen",
    text: "Tippe bei einem Artikel auf „Ich bring’s mit“. Werden mehrere Stück gebraucht, wählst du, wie viele du übernimmst – der Rest bleibt für andere offen. Mit dem × trägst du dich wieder aus.",
  },
  {
    title: "Eigene Artikel",
    text: "Über „Artikel hinzufügen“ ergänzt du, was noch fehlt. Artikel, die du mit deinem Namen angelegt hast, kannst du später über Stift und Papierkorb ändern oder löschen.",
  },
  {
    title: "Abhaken & Einkaufsliste",
    text: "Unter „Meine“ siehst du alles, was du mitbringst. Dort hakst du ab, was du schon besorgt hast, und kopierst deine Einkaufsliste in Notizen oder WhatsApp – oder speicherst sie als .txt.",
  },
];

export function HelpButton({ mode = "potluck" }: { mode?: ListMode }) {
  const [open, setOpen] = useState(false);
  const steps =
    mode === "splitwise"
      ? [NAME_STEP, ...SPLIT_STEPS]
      : mode === "both"
        ? [...STEPS, ...SPLIT_STEPS]
        : STEPS;
  return (
    <>
      <button
        type="button"
        aria-label="So funktioniert’s"
        onClick={() => setOpen(true)}
        className="flex size-11 items-center justify-center rounded-xl text-muted-foreground transition-colors active:bg-accent"
      >
        <CircleHelp className="size-5" />
      </button>
      <Drawer open={open} onOpenChange={setOpen} shouldScaleBackground={false}>
        <DrawerContent className="mx-auto max-h-[92dvh] max-w-xl rounded-t-3xl">
          <DrawerHeader className="text-left">
            <DrawerTitle className="font-display text-2xl">So funktioniert’s</DrawerTitle>
            <DrawerDescription>Kurz erklärt – ganz ohne Anmeldung.</DrawerDescription>
          </DrawerHeader>
          <ol className="space-y-3 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            {steps.map((step, n) => (
              <li
                key={step.title}
                className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-2xl bg-muted p-3"
              >
                <span className="flex size-8 items-center justify-center rounded-full bg-primary font-display font-bold text-primary-foreground">
                  {n + 1}
                </span>
                <div className="min-w-0">
                  <h3 className="font-semibold">{step.title}</h3>
                  <p className="mt-0.5 text-sm text-muted-foreground">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </DrawerContent>
      </Drawer>
    </>
  );
}
