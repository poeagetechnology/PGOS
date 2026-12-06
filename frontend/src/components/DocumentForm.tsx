import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { FormEvent, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Paged, inr } from '../lib/utils';
import { Button, ErrorBox, Field, Input, Select, Textarea } from './ui';

export interface ProductLite { id: string; sku: string; name: string; price: string; taxRate: string; hsnCode: string | null; unit: string; type: string; stockQty: string; trackStock: boolean }

export interface LineState { productId: string; description: string; quantity: string; unitPrice: string; discountPct: string; taxRate: string; hsnCode: string }
export const emptyLine = (): LineState => ({ productId: '', description: '', quantity: '1', unitPrice: '', discountPct: '0', taxRate: '0', hsnCode: '' });

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const QTY = /^\d{1,11}(\.\d{1,3})?$/;
const PCT = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;

/** Preview only: the server recalculates every figure with exact decimals. */
export function previewTotals(lines: LineState[]) {
  const r = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  let subtotal = 0, discount = 0, tax = 0;
  for (const l of lines) {
    const gross = r(Number(l.quantity || 0) * Number(l.unitPrice || 0));
    const d = r((gross * Number(l.discountPct || 0)) / 100);
    subtotal += gross;
    discount += d;
    tax += r(((gross - d) * Number(l.taxRate || 0)) / 100);
  }
  return { subtotal: r(subtotal), discount: r(discount), tax: r(tax), total: r(subtotal - discount + tax) };
}

export function validateLines(lines: LineState[]): string | null {
  if (lines.length === 0) return 'Add at least one line';
  for (const [i, l] of lines.entries()) {
    const n = i + 1;
    if (!l.description.trim()) return `Line ${n}: description is required`;
    if (!QTY.test(l.quantity) || Number(l.quantity) <= 0) return `Line ${n}: quantity must be greater than zero (up to 3 decimals)`;
    if (!MONEY.test(l.unitPrice)) return `Line ${n}: unit price must be an amount with up to 2 decimals`;
    if (!PCT.test(l.discountPct || '0')) return `Line ${n}: discount must be between 0 and 100`;
    if (!PCT.test(l.taxRate || '0')) return `Line ${n}: GST rate must be between 0 and 100`;
  }
  return null;
}

export const linesToPayload = (lines: LineState[]) =>
  lines.map((l) => ({
    ...(l.productId ? { productId: l.productId } : {}),
    description: l.description.trim(), quantity: l.quantity, unitPrice: l.unitPrice, discountPct: l.discountPct || '0', taxRate: l.taxRate || '0',
    ...(l.hsnCode ? { hsnCode: l.hsnCode } : {}),
  }));

export function useProducts() {
  const { can, companyId } = useAuth();
  return useQuery({ queryKey: ['products-all', companyId], queryFn: () => api.get<Paged<ProductLite>>('/products?pageSize=200&active=true'), enabled: can('product:read') });
}

export function LineItemsEditor({ lines, onChange }: { lines: LineState[]; onChange: (l: LineState[]) => void }) {
  const products = useProducts();
  const set = (i: number, patch: Partial<LineState>) => onChange(lines.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  const pick = (i: number, id: string) => {
    const p = products.data?.items.find((x) => x.id === id);
    set(i, p ? { productId: id, description: p.name, unitPrice: Number(p.price).toFixed(2), taxRate: String(Number(p.taxRate)), hsnCode: p.hsnCode ?? '' } : { productId: '' });
  };
  const t = useMemo(() => previewTotals(lines), [lines]);
  return (
    <div className="space-y-3">
      <div className="hidden grid-cols-12 gap-2 text-xs font-semibold tracking-wide text-slate-500 uppercase md:grid">
        <span className="col-span-3">Product</span><span className="col-span-3">Description</span><span>Qty</span><span className="col-span-2">Unit price</span><span>Disc %</span><span>GST %</span>
      </div>
      {lines.map((l, i) => (
        <div key={i} className="grid grid-cols-2 gap-2 md:grid-cols-12" role="group" aria-label={`Line ${i + 1}`}>
          <Select aria-label={`Line ${i + 1} product`} className="col-span-2 md:col-span-3" value={l.productId} onChange={(e) => pick(i, e.target.value)}>
            <option value="">Custom item</option>
            {products.data?.items.map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.name}</option>)}
          </Select>
          <Input aria-label={`Line ${i + 1} description`} className="col-span-2 md:col-span-3" placeholder="Description" value={l.description} onChange={(e) => set(i, { description: e.target.value })} />
          <Input aria-label={`Line ${i + 1} quantity`} inputMode="decimal" value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} />
          <Input aria-label={`Line ${i + 1} unit price`} className="md:col-span-2" inputMode="decimal" placeholder="0.00" value={l.unitPrice} onChange={(e) => set(i, { unitPrice: e.target.value })} />
          <Input aria-label={`Line ${i + 1} discount percent`} inputMode="decimal" value={l.discountPct} onChange={(e) => set(i, { discountPct: e.target.value })} />
          <div className="flex gap-1">
            <Input aria-label={`Line ${i + 1} GST percent`} inputMode="decimal" value={l.taxRate} onChange={(e) => set(i, { taxRate: e.target.value })} />
            <Button type="button" variant="ghost" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => onChange(lines.filter((_, idx) => idx !== i))}><Trash2 className="h-4 w-4" /></Button>
          </div>
        </div>
      ))}
      <Button type="button" variant="secondary" onClick={() => onChange([...lines, emptyLine()])}><Plus className="h-4 w-4" /> Add line</Button>
      <dl className="ml-auto max-w-xs space-y-1 border-t border-slate-100 pt-3 text-sm dark:border-slate-800">
        <div className="flex justify-between"><dt className="text-slate-500">Subtotal</dt><dd>{inr(t.subtotal)}</dd></div>
        <div className="flex justify-between"><dt className="text-slate-500">Discount</dt><dd>− {inr(t.discount)}</dd></div>
        <div className="flex justify-between"><dt className="text-slate-500">GST</dt><dd>{inr(t.tax)}</dd></div>
        <div className="flex justify-between text-base font-semibold"><dt>Total (preview)</dt><dd>{inr(t.total)}</dd></div>
      </dl>
    </div>
  );
}

export interface DocFormValues { customerId: string; date: string; notes: string; lines: LineState[] }

/** Shared editor for quotations (date = valid until, optional) and invoices (date = due date, required). */
export function DocumentForm({ kind, initial, saving, error, onSubmit, onCancel }: {
  kind: 'quotation' | 'invoice'; initial: DocFormValues; saving: boolean; error: unknown; onSubmit: (v: DocFormValues) => void; onCancel: () => void;
}) {
  const { companyId } = useAuth();
  const [v, setV] = useState(initial);
  const [localError, setLocalError] = useState<string | null>(null);
  const customers = useQuery({ queryKey: ['customers-all', companyId], queryFn: () => api.get<Paged<{ id: string; name: string }>>('/customers?pageSize=200') });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!v.customerId) return setLocalError('Choose a customer');
    if (kind === 'invoice' && !v.date) return setLocalError('Due date is required');
    const lineError = validateLines(v.lines);
    if (lineError) return setLocalError(lineError);
    setLocalError(null);
    onSubmit(v);
  };
  return (
    <form onSubmit={submit} className="space-y-5">
      <ErrorBox error={error} />
      {localError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{localError}</div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Customer *">
          <Select value={v.customerId} onChange={(e) => setV({ ...v, customerId: e.target.value })}>
            <option value="">Select a customer…</option>
            {customers.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label={kind === 'invoice' ? 'Due date *' : 'Valid until'}>
          <Input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} />
        </Field>
      </div>
      <LineItemsEditor lines={v.lines} onChange={(lines) => setV({ ...v, lines })} />
      <Field label="Notes / terms"><Textarea value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button type="submit" loading={saving}>Save</Button>
      </div>
    </form>
  );
}
