import {
  ArrowRight,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Trash2,
  Unlock,
} from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import {
  ExpenseForm,
  type ExpenseDraft,
  type ExpenseSubmit,
} from "@/components/mitbring/ExpenseForm";
import { Segmented } from "@/components/mitbring/fields";
import { PaymentForm } from "@/components/mitbring/PaymentForm";
import { fieldClass } from "@/components/mitbring/shared";
import { useListMutation } from "@/components/mitbring/use-list";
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
import {
  formatDate,
  formatTimestamp,
  isTemp,
  sameName,
  tempId,
  withBought,
} from "@/lib/list-logic";
import {
  addExpense,
  addPayment,
  deleteExpense,
  deletePayment,
  savePaypalLink,
  markCostsDone,
  setDueDate,
  settleUp,
  updateExpense,
  type Expense,
  type ListData,
  type Payment,
  type PaymentInput,
} from "@/lib/mitbring-api";
import {
  balanceOf,
  balances,
  byNewest,
  canDeletePayment,
  canEditExpense,
  formatEuro,
  knownNames,
  linkableClaims,
  hasCostsDone,
  linkFor,
  requestFor,
  withCostsDone,
  withPaypalRequest,
  paypalUrl,
  paypalUser,
  settleText,
  simplifyDebts,
  splitSummary,
  todayIso,
  withExpense,
  withExpenseChange,
  withoutExpense,
  withoutPayment,
  withPayment,
  withPaypalLink,
  type Transfer,
} from "@/lib/split-logic";
import { readSession, splitTabStorage, writeSession } from "@/lib/storage";
import { cn } from "@/lib/utils";

const TABS = [
  { value: "settle", label: "Ausgleich" },
  { value: "expenses", label: "Ausgaben" },
  { value: "payments", label: "Zahlungen" },
] as const;
type SplitTab = (typeof TABS)[number]["value"];
const isTab = (v: string | null): v is SplitTab => TABS.some((t) => t.value === v);

/** Who acts: guests are checked by name, a signed-in admin by password. */
type Actor = { actorName: string; adminKey?: string };

export function PackSplit({
  listId,
  data,
  name,
  onName,
  adminKey,
  draft,
  onDraftHandled,
}: {
  listId: string;
  data: ListData;
  name: string;
  onName: (name: string) => void;
  adminKey: string | null;
  /** Handed over from "Meine": opens "Ausgabe eintragen" filled in. */
  draft: ExpenseDraft | null;
  onDraftHandled: () => void;
}) {
  const [tab, setTabState] = useState<SplitTab>("settle");
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Expense | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [paymentInitial, setPaymentInitial] = useState<Partial<PaymentInput> | null>(null);
  const [deletePaymentTarget, setDeletePaymentTarget] = useState<Payment | null>(null);
  const [settleConfirm, setSettleConfirm] = useState(false);

  useEffect(() => {
    const stored = readSession(splitTabStorage(listId));
    if (isTab(stored)) setTabState(stored);
  }, [listId]);
  const setTab = (next: SplitTab) => {
    setTabState(next);
    writeSession(splitTabStorage(listId), next);
  };

  useEffect(() => {
    if (draft) setExpenseOpen(true);
  }, [draft]);

  const actor: Actor = { actorName: name, ...(adminKey ? { adminKey } : {}) };
  const isAdmin = !!adminKey;
  const settled = data.list.financeStatus === "settled";

  // ----- changes, all shown at once --------------------------------------

  const addExp = useListMutation(listId, {
    mutationFn: ({ expense, by }: { expense: Expense; by: Actor }) =>
      addExpense({ listId, ...expense, ...by }),
    patch: (d, { expense }) => {
      const next = withExpense(d, expense);
      return expense.linkedClaimId
        ? {
            ...next,
            items: withBought(next.items, expense.linkedItemId, expense.linkedClaimId, true),
          }
        : next;
    },
    success: ({ expense }) =>
      expense.linkedClaimId ? "Ausgabe eingetragen und abgehakt" : "Ausgabe eingetragen",
  });
  const updExp = useListMutation(listId, {
    mutationFn: ({
      expenseId,
      values,
      by,
    }: {
      expenseId: string;
      values: ExpenseSubmit;
      by: Actor;
    }) => updateExpense({ listId, expenseId, ...values, ...by }),
    patch: (d, { expenseId, values }) => {
      const { linkedItemId: _i, linkedClaimId: _c, ...change } = values;
      return withExpenseChange(d, expenseId, change);
    },
    success: () => "Ausgabe geändert",
  });
  const delExp = useListMutation(listId, {
    mutationFn: ({ expenseId, by }: { expenseId: string; by: Actor }) =>
      deleteExpense({ listId, expenseId, ...by }),
    patch: (d, { expenseId }) => withoutExpense(d, expenseId),
    success: () => "Ausgabe gelöscht",
  });
  const addPay = useListMutation(listId, {
    mutationFn: ({ payment, by }: { payment: Payment; by: Actor }) =>
      addPayment({ listId, ...payment, ...by }),
    patch: (d, { payment }) => withPayment(d, payment),
    success: () => "Zahlung eingetragen",
  });
  const delPay = useListMutation(listId, {
    mutationFn: ({ paymentId, by }: { paymentId: string; by: Actor }) =>
      deletePayment({ listId, paymentId, ...by }),
    patch: (d, { paymentId }) => withoutPayment(d, paymentId),
    success: () => "Zahlung gelöscht",
  });
  // set: own first link, or the admin; request: a guest's change waits for the admin.
  const saveLink = useListMutation(listId, {
    mutationFn: ({ link, by, mode }: { link: string; by: Actor; mode: LinkMode }) =>
      savePaypalLink({
        listId,
        name: by.actorName,
        paypalLink: link,
        ...(mode === "cancel" ? { cancelRequest: true } : {}),
        ...by,
      }),
    patch: (d, { link, by, mode }) =>
      mode === "set"
        ? withPaypalLink(d, by.actorName, link)
        : withPaypalRequest(d, by.actorName, mode === "request" ? link : ""),
    success: ({ link, mode }) =>
      mode === "request"
        ? "Änderung beantragt – der Admin schaut sie sich an"
        : mode === "cancel"
          ? "Antrag zurückgezogen"
          : link
            ? "PayPal-Link gespeichert"
            : "PayPal-Link entfernt",
  });
  const settle = useListMutation(listId, {
    mutationFn: ({ reopen, by }: { reopen: boolean; by: Actor }) =>
      settleUp({ listId, reopen, ...by }),
    patch: (d, { reopen }) => ({
      ...d,
      list: {
        ...d.list,
        financeStatus: reopen ? "open" : "settled",
        settledAt: reopen ? "" : new Date().toISOString(),
      },
    }),
    success: ({ reopen }) =>
      reopen ? "PackSplit ist wieder offen" : "Abgerechnet – jetzt nur noch ausgleichen",
  });
  const dueMutation = useListMutation(listId, {
    mutationFn: ({ dueDate, by }: { dueDate: string; by: Actor }) =>
      setDueDate({ listId, dueDate, ...by }),
    patch: (d, { dueDate }) => ({ ...d, list: { ...d.list, dueDate } }),
    success: ({ dueDate }) => (dueDate ? "Zahlungsfrist gespeichert" : "Zahlungsfrist entfernt"),
  });
  const costsDone = useListMutation(listId, {
    mutationFn: ({ done, by }: { done: boolean; by: Actor }) =>
      markCostsDone({ listId, name: by.actorName, done, ...by }),
    patch: (d, { done, by }) => withCostsDone(d, by.actorName, done),
    success: ({ done }) => (done ? "Danke! Deine Kosten sind alle drin" : "Alles klar, noch offen"),
  });

  const submitExpense = (values: ExpenseSubmit) => {
    setExpenseOpen(false);
    onDraftHandled();
    addExp.mutate({
      expense: {
        ...values,
        expenseId: tempId(),
        createdBy: name || values.paidBy,
        createdAt: new Date().toISOString(),
      },
      by: { ...actor, actorName: name || values.paidBy },
    });
  };
  const submitPayment = (values: PaymentInput) => {
    setPaymentInitial(null);
    recordPayment(values);
  };
  const recordPayment = (values: PaymentInput) =>
    addPay.mutate({
      payment: {
        ...values,
        paymentId: tempId(),
        createdBy: name || values.fromName,
        createdAt: new Date().toISOString(),
      },
      by: { ...actor, actorName: name || values.fromName },
    });

  // ----- what to show ------------------------------------------------------

  const balanceList = balances(data.expenses, data.payments);
  const transfers = simplifyDebts(balanceList);
  const total = data.expenses.reduce((a, e) => a + e.amountCents, 0);
  const mine = balanceOf(balanceList, name);
  const names = knownNames(data, name);
  const linkOptions =
    data.list.mode === "both" ? linkableClaims(data.items, data.expenses, name) : null;
  const itemName = (itemId: string) => data.items.find((i) => i.itemId === itemId)?.itemName;

  const copySettle = async () => {
    const ok = await copyText(settleText(data.list.title, transfers, data.paypalLinks));
    if (ok) toast.success("Ausgleich kopiert – jetzt in WhatsApp einfügen");
    else toast.error("Kopieren hat nicht geklappt");
  };

  const expenses = byNewest(data.expenses, (e) => e.date);
  const payments = byNewest(data.payments, (p) => p.paidAt);

  return (
    <>
      {!name && <NameCard onName={onName} />}

      {settled && (
        <section
          role="status"
          className="mt-5 flex min-w-0 items-start gap-3 rounded-3xl border border-done bg-done p-4 text-done-foreground"
        >
          <Lock className="mt-0.5 size-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Abgerechnet – alle Ausgaben sind drin</p>
            <p className="text-sm">
              {data.list.settledAt ? `Seit ${formatTimestamp(data.list.settledAt)}. ` : ""}
              Jetzt nur noch die Ausgleichszahlungen erledigen.
            </p>
            {isAdmin && (
              <button
                type="button"
                onClick={() => settle.mutate({ reopen: true, by: actor })}
                className="mt-2 inline-flex h-10 items-center gap-1.5 rounded-xl text-sm font-semibold underline-offset-4 hover:underline"
              >
                <Unlock className="size-4" /> Wieder öffnen
              </button>
            )}
          </div>
        </section>
      )}

      {(data.list.dueDate || isAdmin) && (
        <section className="mt-5 rounded-3xl bg-card p-4 shadow-card">
          {isAdmin ? (
            <div className="space-y-1.5">
              <Label htmlFor="due-date">Zahlung fällig bis</Label>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <Input
                  id="due-date"
                  type="date"
                  className={fieldClass}
                  key={data.list.dueDate}
                  defaultValue={data.list.dueDate}
                  onBlur={(e) => {
                    // Saved when the field is left, so a half-typed date is never sent.
                    if (e.target.value !== data.list.dueDate && e.target.value !== "") {
                      dueMutation.mutate({ dueDate: e.target.value, by: actor });
                    }
                  }}
                />
                {data.list.dueDate && (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-12 rounded-xl px-4 shadow-none"
                    onClick={() => dueMutation.mutate({ dueDate: "", by: actor })}
                  >
                    Entfernen
                  </Button>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                Gilt nur für diese Liste; alle sehen die Frist.
              </p>
            </div>
          ) : (
            <p className="font-semibold">
              Zahlung fällig bis {formatDate(data.list.dueDate)}
              {data.list.dueDate < todayIso() && (
                <span className="ml-2 text-sm font-semibold text-destructive">überfällig</span>
              )}
            </p>
          )}
        </section>
      )}

      <section className="mt-5 rounded-3xl bg-primary p-5 text-primary-foreground shadow-card">
        <div className="flex items-end justify-between gap-3">
          <p className="font-medium">
            {data.expenses.length === 0
              ? "Noch keine Ausgaben"
              : `${data.expenses.length} ${data.expenses.length === 1 ? "Ausgabe" : "Ausgaben"} gesamt`}
          </p>
          <p className="font-display text-3xl leading-none font-bold tabular-nums">
            {formatEuro(total)}
          </p>
        </div>
        {name && (
          <p className="mt-3 rounded-2xl bg-primary-foreground/15 px-3 py-2 font-semibold">
            {mine > 0
              ? `Du bekommst noch ${formatEuro(mine)}`
              : mine < 0
                ? `Du zahlst noch ${formatEuro(-mine)}`
                : "Du bist ausgeglichen"}
          </p>
        )}
      </section>

      <Segmented
        className="mt-5"
        label="PackSplit-Bereich"
        options={TABS}
        value={tab}
        onChange={setTab}
      />

      {tab === "settle" && (
        <SettleTab
          data={data}
          name={name}
          isAdmin={isAdmin}
          settled={settled}
          transfers={transfers}
          balanceList={balanceList}
          onCopy={copySettle}
          onRecord={recordPayment}
          onOpenPayment={setPaymentInitial}
          onSaveLink={(link, mode) => saveLink.mutate({ link, by: actor, mode })}
          onSettle={() => setSettleConfirm(true)}
          onCostsDone={(done) => costsDone.mutate({ done, by: actor })}
        />
      )}

      {tab === "expenses" &&
        (expenses.length === 0 ? (
          <Empty>Noch keine Ausgaben. Trag die erste über „Ausgabe eintragen“ ein.</Empty>
        ) : (
          <ul className="mt-5 space-y-3">
            {expenses.map((e) => (
              <ExpenseCard
                key={e.expenseId}
                expense={e}
                linkedName={e.linkedItemId ? itemName(e.linkedItemId) : undefined}
                canEdit={!settled && canEditExpense(e, name, isAdmin)}
                onEdit={() => setEditTarget(e)}
                onDelete={() => setDeleteTarget(e)}
              />
            ))}
          </ul>
        ))}

      {tab === "payments" &&
        (payments.length === 0 ? (
          <Empty>Noch keine Zahlungen. Wer jemandem Geld gibt, trägt es hier ein.</Empty>
        ) : (
          <ul className="mt-5 space-y-3">
            {payments.map((p) => (
              <PaymentCard
                key={p.paymentId}
                payment={p}
                canDelete={canDeletePayment(p, name, isAdmin)}
                onDelete={() => setDeletePaymentTarget(p)}
              />
            ))}
          </ul>
        ))}

      <div className="fixed inset-x-0 bottom-0 z-40 bg-linear-to-t from-background via-background to-transparent px-4 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {tab === "payments" || settled ? (
          <Button
            className="mx-auto flex h-14 w-full max-w-xl rounded-2xl text-base font-semibold shadow-card"
            onClick={() => setPaymentInitial({})}
          >
            <Plus className="size-5" /> Zahlung eintragen
          </Button>
        ) : (
          <Button
            className="mx-auto flex h-14 w-full max-w-xl rounded-2xl text-base font-semibold shadow-card"
            onClick={() => setExpenseOpen(true)}
          >
            <Plus className="size-5" /> Ausgabe eintragen
          </Button>
        )}
      </div>

      <Drawer
        open={expenseOpen}
        onOpenChange={(open) => {
          setExpenseOpen(open);
          if (!open) onDraftHandled();
        }}
        shouldScaleBackground={false}
      >
        <DrawerContent className="mx-auto max-h-[92dvh] max-w-xl rounded-t-3xl">
          <DrawerHeader className="text-left">
            <DrawerTitle className="font-display text-2xl">Ausgabe eintragen</DrawerTitle>
            <DrawerDescription>Wer hat was bezahlt – und für wen?</DrawerDescription>
          </DrawerHeader>
          {expenseOpen && (
            <ExpenseForm
              key={draft?.linkedClaimId ?? "new"}
              draft={draft}
              names={names}
              headcounts={data.headcounts}
              me={name}
              isAdmin={isAdmin}
              linkOptions={linkOptions}
              onSubmit={submitExpense}
            />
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
                <DrawerTitle className="font-display text-2xl">Ausgabe bearbeiten</DrawerTitle>
                <DrawerDescription>{editTarget.title}</DrawerDescription>
              </DrawerHeader>
              <ExpenseForm
                key={editTarget.expenseId}
                initial={editTarget}
                names={names}
                headcounts={data.headcounts}
                me={name}
                isAdmin={isAdmin}
                linkOptions={null}
                onSubmit={(values) => {
                  const expenseId = editTarget.expenseId;
                  setEditTarget(null);
                  updExp.mutate({ expenseId, values, by: actor });
                }}
              />
            </>
          )}
        </DrawerContent>
      </Drawer>

      <Drawer
        open={!!paymentInitial}
        onOpenChange={(open) => !open && setPaymentInitial(null)}
        shouldScaleBackground={false}
      >
        <DrawerContent className="mx-auto max-h-[92dvh] max-w-xl rounded-t-3xl">
          <DrawerHeader className="text-left">
            <DrawerTitle className="font-display text-2xl">Zahlung eintragen</DrawerTitle>
            <DrawerDescription>Wer hat wem Geld gegeben?</DrawerDescription>
          </DrawerHeader>
          {paymentInitial && (
            <PaymentForm
              initial={paymentInitial}
              names={names}
              me={name}
              isAdmin={isAdmin}
              onSubmit={submitPayment}
            />
          )}
        </DrawerContent>
      </Drawer>

      <Confirm
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Ausgabe wirklich löschen?"
        text={
          deleteTarget
            ? `„${deleteTarget.title}“ (${formatEuro(deleteTarget.amountCents)}) wird aus PackSplit entfernt.`
            : ""
        }
        action="Löschen"
        destructive
        onConfirm={() =>
          deleteTarget && delExp.mutate({ expenseId: deleteTarget.expenseId, by: actor })
        }
      />
      <Confirm
        open={!!deletePaymentTarget}
        onClose={() => setDeletePaymentTarget(null)}
        title="Zahlung wirklich löschen?"
        text={
          deletePaymentTarget
            ? `${deletePaymentTarget.fromName} → ${deletePaymentTarget.toName}: ${formatEuro(deletePaymentTarget.amountCents)}`
            : ""
        }
        action="Löschen"
        destructive
        onConfirm={() =>
          deletePaymentTarget &&
          delPay.mutate({ paymentId: deletePaymentTarget.paymentId, by: actor })
        }
      />
      <Confirm
        open={settleConfirm}
        onClose={() => setSettleConfirm(false)}
        title="Sind alle Ausgaben drin?"
        text="Danach kann niemand mehr Ausgaben eintragen oder ändern – nur noch Zahlungen. Der Admin kann PackSplit wieder öffnen."
        action="Ja, abrechnen"
        onConfirm={() => settle.mutate({ reopen: false, by: actor })}
      />
    </>
  );
}

function SettleTab({
  data,
  name,
  isAdmin,
  settled,
  transfers,
  balanceList,
  onCopy,
  onRecord,
  onOpenPayment,
  onSaveLink,
  onSettle,
  onCostsDone,
}: {
  data: ListData;
  name: string;
  isAdmin: boolean;
  settled: boolean;
  transfers: Transfer[];
  balanceList: { name: string; cents: number }[];
  onCopy: () => void;
  onRecord: (p: PaymentInput) => void;
  onOpenPayment: (p: Partial<PaymentInput>) => void;
  onSaveLink: (link: string, mode: LinkMode) => void;
  onSettle: () => void;
  onCostsDone: (done: boolean) => void;
}) {
  const nothingYet = data.expenses.length === 0 && data.payments.length === 0;
  return (
    <>
      {nothingYet ? (
        <Empty>
          Noch keine Ausgaben. Sobald jemand etwas bezahlt hat, steht hier, wer wem wie viel
          schuldet.
        </Empty>
      ) : (
        <>
          <h2 className="mt-6 mb-2 px-1 text-sm font-bold tracking-wide text-muted-foreground uppercase">
            So wird ausgeglichen
          </h2>
          {transfers.length === 0 ? (
            <div className="flex items-center gap-2 rounded-3xl bg-card p-4 font-semibold shadow-card">
              <CheckCircle2 className="size-5 text-brand" /> Alles ausgeglichen 🎉
            </div>
          ) : (
            <ul className="space-y-3">
              {transfers.map((t) => (
                <TransferCard
                  key={`${t.from}>${t.to}`}
                  transfer={t}
                  name={name}
                  isAdmin={isAdmin}
                  link={linkFor(data.paypalLinks, t.to)}
                  onRecord={onRecord}
                  onOpenPayment={onOpenPayment}
                />
              ))}
            </ul>
          )}

          {transfers.length > 0 && (
            <Button
              variant={settled ? "default" : "outline"}
              onClick={onCopy}
              className={cn(
                "mt-3 h-12 w-full rounded-2xl text-base font-semibold",
                !settled && "shadow-none",
              )}
            >
              <Copy className="size-4" /> Ausgleich für WhatsApp kopieren
            </Button>
          )}

          <h2 className="mt-6 mb-2 px-1 text-sm font-bold tracking-wide text-muted-foreground uppercase">
            Salden
          </h2>
          <ul className="divide-y divide-border rounded-3xl bg-card px-4 shadow-card">
            {balanceList.map((b) => (
              <li key={b.name} className="flex min-h-12 items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate font-semibold">
                  {b.name}
                  {sameName(b.name, name) && (
                    <span className="font-normal text-muted-foreground"> (du)</span>
                  )}
                  {!settled && hasCostsDone(data, b.name) && (
                    <CheckCircle2
                      className="ml-1.5 inline size-4 align-[-2px] text-brand"
                      aria-label="hat alles eingetragen"
                    />
                  )}
                </span>
                <span
                  className={cn(
                    "shrink-0 text-sm tabular-nums",
                    b.cents > 0 ? "font-semibold text-brand" : "text-muted-foreground",
                  )}
                >
                  {b.cents > 0
                    ? `bekommt ${formatEuro(b.cents)}`
                    : b.cents < 0
                      ? `zahlt ${formatEuro(-b.cents)}`
                      : "ausgeglichen"}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {name && (
        <PaypalCard
          key={`${linkFor(data.paypalLinks, name)}|${requestFor(data.paypalLinks, name)}`}
          link={linkFor(data.paypalLinks, name)}
          request={requestFor(data.paypalLinks, name)}
          isAdmin={isAdmin}
          onSave={onSaveLink}
        />
      )}

      {/* The admin only confirms for themselves when they take part in this list. */}
      {!settled && name && (!isAdmin || knownNames(data, "").some((n) => sameName(n, name))) && (
        <CostsDoneCard done={hasCostsDone(data, name)} onChange={onCostsDone} />
      )}

      {!settled && isAdmin && (
        <SettleCard people={knownNames(data, "")} data={data} onSettle={onSettle} />
      )}
    </>
  );
}

/** Each guest says for themselves that all their costs are in; settling is the admin's. */
function CostsDoneCard({ done, onChange }: { done: boolean; onChange: (done: boolean) => void }) {
  return done ? (
    <section
      role="status"
      className="mt-6 flex min-w-0 items-start gap-3 rounded-3xl border border-done bg-done p-4 text-done-foreground"
    >
      <CheckCircle2 className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0">
        <p className="font-semibold">Deine Kosten sind alle drin</p>
        <p className="text-sm">Abgerechnet wird, sobald der Admin es freigibt.</p>
        <button
          type="button"
          onClick={() => onChange(false)}
          className="mt-1 h-10 rounded-xl text-sm font-semibold underline-offset-4 hover:underline"
        >
          Doch noch was vergessen?
        </button>
      </div>
    </section>
  ) : (
    <section className="mt-6 rounded-3xl border border-dashed border-input p-4">
      <p className="font-semibold">Hast du alles eingetragen?</p>
      <p className="mt-0.5 text-sm text-muted-foreground">
        Sag Bescheid, wenn alle deine Ausgaben drin sind. Abgerechnet wird dann vom Admin.
      </p>
      <Button
        variant="outline"
        onClick={() => onChange(true)}
        className="mt-3 h-12 w-full rounded-2xl text-base font-semibold shadow-none"
      >
        <CheckCircle2 className="size-4" /> Meine Kosten sind alle drin
      </Button>
    </section>
  );
}

/** Admin: who has confirmed, and the button that closes PackSplit for new expenses. */
function SettleCard({
  people,
  data,
  onSettle,
}: {
  people: string[];
  data: ListData;
  onSettle: () => void;
}) {
  const done = people.filter((p) => hasCostsDone(data, p));
  const all = people.length > 0 && done.length === people.length;
  return (
    <section className="mt-6 rounded-3xl bg-card p-4 shadow-card">
      <p className="flex items-center gap-2 font-semibold">
        <Lock className="size-4" /> Abrechnen
      </p>
      <p className="mt-0.5 text-sm text-muted-foreground">
        {people.length === 0
          ? "Noch niemand dabei."
          : `${done.length} von ${people.length} haben gemeldet, dass ihre Kosten drin sind.`}
      </p>
      {people.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {people.map((p) => {
            const ok = hasCostsDone(data, p);
            return (
              <li
                key={p}
                className={cn(
                  "inline-flex h-8 max-w-full items-center gap-1 rounded-full px-3 text-sm font-semibold",
                  ok ? "bg-done text-done-foreground" : "bg-secondary text-muted-foreground",
                )}
              >
                {ok && <CheckCircle2 className="size-3.5 shrink-0" />}
                <span className="truncate">{p}</span>
                <span className="sr-only">{ok ? "– alles drin" : "– noch offen"}</span>
              </li>
            );
          })}
        </ul>
      )}
      <Button
        variant={all ? "default" : "outline"}
        onClick={onSettle}
        className={cn(
          "mt-3 h-12 w-full rounded-2xl text-base font-semibold",
          !all && "shadow-none",
        )}
      >
        <Lock className="size-4" /> {all ? "Jetzt abrechnen" : "Trotzdem abrechnen"}
      </Button>
    </section>
  );
}

function TransferCard({
  transfer: t,
  name,
  isAdmin,
  link,
  onRecord,
  onOpenPayment,
}: {
  transfer: Transfer;
  name: string;
  isAdmin: boolean;
  link: string;
  onRecord: (p: PaymentInput) => void;
  onOpenPayment: (p: Partial<PaymentInput>) => void;
}) {
  const iPay = sameName(t.from, name);
  const iGet = sameName(t.to, name);
  const url = paypalUrl(link, t.amountCents);
  const prefill = { fromName: t.from, toName: t.to, amountCents: t.amountCents };
  return (
    <li
      className={cn(
        "min-w-0 rounded-3xl border bg-card p-4 shadow-card",
        iPay ? "border-primary" : "border-transparent",
      )}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 font-semibold break-words">
          {iPay ? "Du" : t.from} <ArrowRight className="size-4 shrink-0 text-muted-foreground" />{" "}
          {iGet ? "dich" : t.to}
        </p>
        <p className="font-display text-xl font-bold tabular-nums">{formatEuro(t.amountCents)}</p>
      </div>

      {iPay && (
        <div className="mt-3 flex min-w-0 flex-wrap gap-2">
          {url ? (
            <>
              <Button
                asChild
                className="h-12 max-w-full min-w-0 flex-[1_1_12rem] rounded-2xl px-3 text-base font-semibold"
              >
                <a href={url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="size-4" /> Per PayPal zahlen
                </a>
              </Button>
              <Button
                variant="outline"
                className="h-12 max-w-full min-w-0 flex-[1_1_12rem] rounded-2xl px-3 text-base font-semibold shadow-none"
                onClick={() =>
                  onRecord({
                    ...prefill,
                    method: "PayPal",
                    paidAt: todayIso(),
                    note: "",
                  })
                }
              >
                <CheckCircle2 className="size-4" />{" "}
                <span className="truncate">Als per PayPal bezahlt eintragen</span>
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              className="h-12 w-full rounded-2xl text-base font-semibold shadow-none"
              onClick={() => onOpenPayment({ ...prefill, method: "Bar" })}
            >
              <CheckCircle2 className="size-4" /> Als bezahlt eintragen
            </Button>
          )}
          {!url && (
            <p className="text-sm text-muted-foreground">
              {t.to} hat noch keinen PayPal.me-Link hinterlegt.
            </p>
          )}
        </div>
      )}
      {!iPay && (iGet || isAdmin) && (
        <button
          type="button"
          onClick={() => onOpenPayment({ ...prefill, method: "Bar" })}
          className="mt-2 inline-flex h-10 items-center gap-1.5 rounded-xl text-sm font-semibold text-brand"
        >
          <CheckCircle2 className="size-4" />
          {iGet ? "Geld bekommen? Eintragen" : "Als bezahlt eintragen"}
        </button>
      )}
    </li>
  );
}

type LinkMode = "set" | "request" | "cancel";

/**
 * The link counts in every list. A guest sets it once; a later change is a request the admin
 * approves, so nobody can redirect payments under someone else's name. The admin changes it freely.
 */
function PaypalCard({
  link,
  request,
  isAdmin,
  onSave,
}: {
  link: string;
  request: string;
  isAdmin: boolean;
  onSave: (link: string, mode: LinkMode) => void;
}) {
  const [editing, setEditing] = useState(!link);
  const [draft, setDraft] = useState(link);
  const invalid = draft.trim() !== "" && !paypalUser(draft);
  const asks = !!link && !isAdmin;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const user = paypalUser(draft);
    if (!user) return;
    const next = `https://paypal.me/${user}`;
    setEditing(false);
    if (next !== link) onSave(next, asks ? "request" : "set");
  };

  return (
    <section className="mt-6 min-w-0 rounded-3xl bg-card p-4 shadow-card">
      <p className="flex items-center gap-2 font-semibold">
        <Link2 className="size-4" /> Dein PayPal.me-Link
      </p>
      <p className="mt-0.5 text-sm text-muted-foreground">
        {isAdmin
          ? "Gilt in allen Listen."
          : link
            ? "Gilt in allen Listen. Ändern kannst du ihn über einen Antrag an den Admin."
            : "Gilt in allen Listen. Danach ändert ihn nur noch der Admin – auf deinen Antrag."}
      </p>
      {request && !editing && (
        <div className="mt-2 rounded-2xl bg-accent p-3 text-sm text-accent-foreground">
          <p>
            Änderung beantragt: <strong>{request.replace(/^https:\/\//, "")}</strong> – wartet auf
            den Admin.
          </p>
          <button
            type="button"
            onClick={() => onSave("", "cancel")}
            className="mt-1 h-9 rounded-lg font-semibold text-brand"
          >
            Antrag zurückziehen
          </button>
        </div>
      )}
      {editing ? (
        <form onSubmit={submit} className="mt-2 space-y-1.5">
          <Label htmlFor="paypal-link" className="sr-only">
            PayPal.me-Link
          </Label>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <Input
              id="paypal-link"
              className={cn(fieldClass, invalid && "border-destructive")}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="paypal.me/deinname"
              autoComplete="off"
              inputMode="url"
              maxLength={80}
            />
            <Button
              type="submit"
              disabled={!paypalUser(draft)}
              className="h-12 rounded-xl px-4 text-base font-semibold"
            >
              {asks ? "Beantragen" : "Speichern"}
            </Button>
          </div>
          <p className={cn("text-sm", invalid ? "text-destructive" : "text-muted-foreground")}>
            {invalid
              ? "Bitte so eingeben: paypal.me/deinname"
              : asks
                ? "Der Admin bestätigt die Änderung; bis dahin gilt der bisherige Link."
                : "Dann können dir andere mit einem Tipp den richtigen Betrag schicken."}
          </p>
          {link && (
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="h-10 rounded-lg text-sm font-semibold text-muted-foreground"
            >
              Abbrechen
            </button>
          )}
        </form>
      ) : (
        <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <p className="min-w-0 truncate text-muted-foreground">
            {link.replace(/^https:\/\//, "")}
          </p>
          <div className="flex shrink-0">
            {(isAdmin || !request) && (
              <button
                type="button"
                onClick={() => {
                  setDraft(link);
                  setEditing(true);
                }}
                className="h-11 rounded-xl px-3 text-sm font-semibold text-brand active:bg-accent"
              >
                {asks ? "Änderung beantragen" : "Ändern"}
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => onSave("", "set")}
                className="h-11 rounded-xl px-3 text-sm font-semibold text-muted-foreground active:bg-accent"
              >
                Entfernen
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function ExpenseCard({
  expense: e,
  linkedName,
  canEdit,
  onEdit,
  onDelete,
}: {
  expense: Expense;
  linkedName: string | undefined;
  canEdit: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const saving = isTemp(e.expenseId);
  const iconButton =
    "flex size-11 items-center justify-center rounded-xl text-muted-foreground transition-colors";
  return (
    <li
      aria-busy={saving}
      className={cn(
        "min-w-0 rounded-3xl bg-card p-4 shadow-card transition-opacity",
        saving && "opacity-60",
      )}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="min-w-0">
          <h3 className="font-display text-xl leading-snug font-bold break-words">{e.title}</h3>
          <p className="mt-0.5 text-sm break-words text-muted-foreground">
            bezahlt von <span className="font-semibold text-foreground">{e.paidBy}</span>
            {e.date && ` · ${formatDate(e.date)}`}
          </p>
        </div>
        <p className="font-display text-xl font-bold tabular-nums">{formatEuro(e.amountCents)}</p>
      </div>
      {e.linkedItemId && (
        <span className="mt-2 inline-flex h-7 items-center gap-1 rounded-full bg-done px-2.5 text-xs font-semibold text-done-foreground">
          <Link2 className="size-3.5" /> Listenartikel{linkedName ? `: ${linkedName}` : ""}
        </span>
      )}
      <p className="mt-2 text-sm text-muted-foreground">
        {splitSummary(e)}:{" "}
        {e.splits.map((s) => `${s.name} ${formatEuro(s.amountCents)}`).join(" · ")}
      </p>
      {e.note && <p className="mt-1 text-sm break-words text-muted-foreground">{e.note}</p>}
      {saving ? (
        <span className="mt-2 inline-flex h-8 items-center gap-1.5 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> wird gespeichert …
        </span>
      ) : (
        canEdit && (
          <div className="-mb-1.5 mt-1 -ml-1.5 flex">
            <button
              type="button"
              onClick={onEdit}
              aria-label={`${e.title} bearbeiten`}
              className={cn(iconButton, "active:bg-accent active:text-accent-foreground")}
            >
              <Pencil className="size-5" />
            </button>
            <button
              type="button"
              onClick={onDelete}
              aria-label={`${e.title} löschen`}
              className={cn(iconButton, "active:bg-destructive/10 active:text-destructive")}
            >
              <Trash2 className="size-5" />
            </button>
          </div>
        )
      )}
    </li>
  );
}

function PaymentCard({
  payment: p,
  canDelete,
  onDelete,
}: {
  payment: Payment;
  canDelete: boolean;
  onDelete: () => void;
}) {
  const saving = isTemp(p.paymentId);
  return (
    <li
      aria-busy={saving}
      className={cn(
        "grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-3xl bg-card p-4 shadow-card transition-opacity",
        saving && "opacity-60",
      )}
    >
      <div className="min-w-0">
        <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 font-semibold break-words">
          {p.fromName} <ArrowRight className="size-4 shrink-0 text-muted-foreground" /> {p.toName}
        </p>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {formatEuro(p.amountCents)} · {p.method}
          {p.paidAt && ` · ${formatDate(p.paidAt)}`}
        </p>
        {p.note && <p className="mt-0.5 text-sm break-words text-muted-foreground">{p.note}</p>}
      </div>
      {saving ? (
        <Loader2
          className="size-4 animate-spin text-muted-foreground"
          aria-label="wird gespeichert"
        />
      ) : (
        canDelete && (
          <button
            type="button"
            onClick={onDelete}
            aria-label="Zahlung löschen"
            className="flex size-11 items-center justify-center rounded-xl text-muted-foreground transition-colors active:bg-destructive/10 active:text-destructive"
          >
            <Trash2 className="size-5" />
          </button>
        )
      )}
    </li>
  );
}

function NameCard({ onName }: { onName: (name: string) => void }) {
  const [draft, setDraft] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draft.trim()) onName(draft.trim());
  };
  return (
    <form onSubmit={submit} className="mt-5 space-y-1.5 rounded-3xl bg-card p-4 shadow-card">
      <Label htmlFor="split-name">Wie heißt du?</Label>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <Input
          id="split-name"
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
        Dann siehst du, was du bekommst oder noch zahlen musst.
      </p>
    </form>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="mt-6 rounded-3xl border border-dashed border-input p-8 text-center text-muted-foreground">
      {children}
    </div>
  );
}

function Confirm({
  open,
  onClose,
  title,
  text,
  action,
  destructive,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  text: string;
  action: string;
  destructive?: boolean;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent className="max-w-sm rounded-3xl">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel className="h-12 rounded-xl text-base">Abbrechen</AlertDialogCancel>
          <AlertDialogAction
            className={cn(
              "h-12 rounded-xl text-base",
              destructive && "bg-destructive text-destructive-foreground hover:bg-destructive/90",
            )}
            onClick={onConfirm}
          >
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
