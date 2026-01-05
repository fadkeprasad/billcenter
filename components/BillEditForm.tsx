"use client";

import { useMemo, useState } from "react";
import { ACCOUNT_TYPES, CATEGORY_TREE } from "@/lib/extraction/categories";

export function BillEditForm({
  billId,
  merchantDisplay,
  amountCents,
  dueDate,
  status,
  categoryMain,
  categorySub,
  accountType,
  payUrl,
  statementUrl
}: {
  billId: string;
  merchantDisplay: string;
  amountCents: number | null;
  dueDate: string | null;
  status: string;
  categoryMain?: string | null;
  categorySub?: string | null;
  accountType?: string | null;
  payUrl?: string | null;
  statementUrl?: string | null;
}) {
  const [merchant, setMerchant] = useState(merchantDisplay);
  const [amount, setAmount] = useState(amountCents ? (amountCents / 100).toFixed(2) : "");
  const [date, setDate] = useState(dueDate ?? "");
  const [billStatus, setBillStatus] = useState(status);
  const [category, setCategory] = useState(categoryMain ?? "Other");
  const [subcategory, setSubcategory] = useState(categorySub ?? "Other");
  const [type, setType] = useState(accountType ?? "other");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const subcategories = useMemo(() => {
    return CATEGORY_TREE.find((node) => node.main === category)?.subs ?? ["Other"];
  }, [category]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);

    const amountNumber = Number.parseFloat(amount);
    const amountCentsValue = Number.isNaN(amountNumber) ? 0 : Math.round(amountNumber * 100);

    const response = await fetch(`/api/bills/${billId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        merchant_display: merchant,
        amount_cents: amountCentsValue,
        due_date: date,
        status: billStatus,
        category_main: category,
        category_sub: subcategory,
        account_type: type
      })
    });

    setSaving(false);
    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: "Failed to update" }));
      setMessage(error.error ?? "Failed to update");
      return;
    }

    setMessage("Saved.");
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <label className="block text-sm">
        Merchant
        <input
          className="mt-1 w-full rounded-xl border border-ink/10 px-3 py-2"
          value={merchant}
          onChange={(event) => setMerchant(event.target.value)}
          required
        />
      </label>
      <label className="block text-sm">
        Amount
        <input
          className="mt-1 w-full rounded-xl border border-ink/10 px-3 py-2"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          inputMode="decimal"
          required
        />
      </label>
      <label className="block text-sm">
        Due date
        <input
          className="mt-1 w-full rounded-xl border border-ink/10 px-3 py-2"
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
          required
        />
      </label>
      <label className="block text-sm">
        Status
        <select
          className="mt-1 w-full rounded-xl border border-ink/10 px-3 py-2"
          value={billStatus}
          onChange={(event) => setBillStatus(event.target.value)}
        >
          <option value="unpaid">Unpaid</option>
          <option value="paid">Paid</option>
          <option value="unknown">Unknown</option>
        </select>
      </label>
      <label className="block text-sm">
        Category
        <select
          className="mt-1 w-full rounded-xl border border-ink/10 px-3 py-2"
          value={category}
          onChange={(event) => {
            const next = event.target.value;
            setCategory(next);
            const nextSub = CATEGORY_TREE.find((node) => node.main === next)?.subs?.[0] ?? "Other";
            setSubcategory(nextSub);
          }}
        >
          {CATEGORY_TREE.map((node) => (
            <option key={node.main} value={node.main}>
              {node.main}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        Subcategory
        <select
          className="mt-1 w-full rounded-xl border border-ink/10 px-3 py-2"
          value={subcategory}
          onChange={(event) => setSubcategory(event.target.value)}
        >
          {subcategories.map((sub) => (
            <option key={sub} value={sub}>
              {sub}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        Account type
        <select
          className="mt-1 w-full rounded-xl border border-ink/10 px-3 py-2"
          value={type}
          onChange={(event) => setType(event.target.value)}
        >
          {ACCOUNT_TYPES.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </label>
      {payUrl || statementUrl ? (
        <div className="rounded-xl border border-ink/10 bg-sand/40 p-3 text-xs text-slate-600">
          <div className="font-semibold text-slate-700">Links</div>
          {payUrl ? (
            <a href={payUrl} target="_blank" rel="noreferrer" className="mt-1 block underline">
              Pay bill
            </a>
          ) : null}
          {statementUrl ? (
            <a href={statementUrl} target="_blank" rel="noreferrer" className="mt-1 block underline">
              View statement
            </a>
          ) : null}
        </div>
      ) : null}
      <button className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-sand" disabled={saving}>
        {saving ? "Saving..." : "Save changes"}
      </button>
      {message ? <div className="text-xs text-slate-600">{message}</div> : null}
    </form>
  );
}
