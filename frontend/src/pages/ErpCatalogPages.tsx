import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Pencil, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ProductLite, useProducts } from '../components/DocumentForm';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Input, Modal, PageHeader, Pagination, Select, Spinner, Table, Td, Textarea, Th, statusTone } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Paged, clean, dateFmt, dateTimeFmt, inr } from '../lib/utils';
import { Kpi } from './DashboardPage';

interface Product extends ProductLite { description: string | null; costPrice: string; reorderLevel: string; active: boolean; category: { id: string; name: string } | null; categoryId: string | null }
interface Category { id: string; name: string }

const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Up to 2 decimals');
const qty = z.string().regex(/^\d{1,11}(\.\d{1,3})?$/, 'Up to 3 decimals');
const pct = z.string().regex(/^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/, 'Between 0 and 100');

const productSchema = z.object({
  sku: z.string().min(1, 'SKU is required').max(40),
  name: z.string().min(2, 'Name is required').max(200),
  type: z.enum(['PRODUCT', 'SERVICE']),
  unit: z.string().max(20),
  price: money, costPrice: money, taxRate: pct,
  hsnCode: z.string().max(20),
  trackStock: z.boolean(),
  reorderLevel: qty,
  openingStock: z.union([z.literal(''), qty]),
  categoryId: z.string(),
  description: z.string().max(1000),
});
type ProductForm = z.infer<typeof productSchema>;

function ProductModal({ open, onClose, product, categories }: { open: boolean; onClose: () => void; product?: Product; categories: Category[] }) {
  const qc = useQueryClient();
  const { register, handleSubmit, watch, formState } = useForm<ProductForm>({
    resolver: zodResolver(productSchema),
    values: {
      sku: product?.sku ?? '', name: product?.name ?? '', type: (product?.type as 'PRODUCT' | 'SERVICE') ?? 'PRODUCT', unit: product?.unit ?? 'nos',
      price: product ? Number(product.price).toFixed(2) : '0', costPrice: product ? Number(product.costPrice).toFixed(2) : '0', taxRate: product ? String(Number(product.taxRate)) : '0',
      hsnCode: product?.hsnCode ?? '', trackStock: product?.trackStock ?? true, reorderLevel: product ? String(Number(product.reorderLevel)) : '0', openingStock: '',
      categoryId: product?.categoryId ?? '', description: product?.description ?? '',
    },
  });
  const type = watch('type');
  const save = useMutation({
    mutationFn: (v: ProductForm) => {
      if (product) {
        const { type: _t, openingStock: _o, ...rest } = v;
        return api.patch(`/products/${product.id}`, clean(rest));
      }
      return api.post('/products', clean(v));
    },
    onSuccess: () => { ['products', 'products-all', 'inventory'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); onClose(); },
  });
  return (
    <Modal open={open} onClose={onClose} title={product ? 'Edit product' : 'New product or service'} wide>
      <form className="space-y-4" onSubmit={handleSubmit((v) => save.mutate(v))}>
        <ErrorBox error={save.error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="SKU *" error={formState.errors.sku?.message}><Input {...register('sku')} /></Field>
          <Field label="Name *" error={formState.errors.name?.message}><Input {...register('name')} /></Field>
          <Field label="Type"><Select {...register('type')} disabled={!!product}><option value="PRODUCT">Product (stock item)</option><option value="SERVICE">Service</option></Select></Field>
          <Field label="Category"><Select {...register('categoryId')}><option value="">—</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Selling price (₹)" error={formState.errors.price?.message}><Input inputMode="decimal" {...register('price')} /></Field>
          <Field label="Cost price (₹)" error={formState.errors.costPrice?.message}><Input inputMode="decimal" {...register('costPrice')} /></Field>
          <Field label="GST rate (%)" error={formState.errors.taxRate?.message} hint="Set the rate that applies; nothing is assumed."><Input inputMode="decimal" {...register('taxRate')} /></Field>
          <Field label="HSN / SAC code"><Input {...register('hsnCode')} /></Field>
          <Field label="Unit"><Input {...register('unit')} /></Field>
          {type === 'PRODUCT' && <Field label="Reorder level" error={formState.errors.reorderLevel?.message}><Input inputMode="decimal" {...register('reorderLevel')} /></Field>}
          {type === 'PRODUCT' && !product && <Field label="Opening stock" error={formState.errors.openingStock?.message}><Input inputMode="decimal" {...register('openingStock')} /></Field>}
          {type === 'PRODUCT' && <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" {...register('trackStock')} /> Track stock levels</label>}
        </div>
        <Field label="Description"><Textarea {...register('description')} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Save</Button></div>
      </form>
    </Modal>
  );
}

export function ProductsPage() {
  const { can, companyId } = useAuth();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [catName, setCatName] = useState('');
  const qs = new URLSearchParams({ ...clean({ q: search, categoryId }) as Record<string, string>, page: String(page) }).toString();
  const q = useQuery({ queryKey: ['products', companyId, qs], queryFn: () => api.get<Paged<Product>>(`/products?${qs}`) });
  const cats = useQuery({ queryKey: ['categories', companyId], queryFn: () => api.get<Category[]>('/product-categories') });
  const addCat = useMutation({ mutationFn: () => api.post('/product-categories', { name: catName.trim() }), onSuccess: () => { setCatName(''); qc.invalidateQueries({ queryKey: ['categories'] }); } });
  const delCat = useMutation({ mutationFn: (id: string) => api.delete(`/product-categories/${id}`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['categories'] }); qc.invalidateQueries({ queryKey: ['products'] }); } });
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/products/${id}`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['products'] }); qc.invalidateQueries({ queryKey: ['products-all'] }); } });
  return (
    <>
      <PageHeader title="Products & services" subtitle="Catalogue with GST rates, pricing and stock" actions={can('product:create') && <Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> New product</Button>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Input aria-label="Search products" placeholder="Search name or SKU…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <Select aria-label="Filter by category" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setPage(1); }}><option value="">All categories</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
      </div>
      <ErrorBox error={del.error ?? addCat.error ?? delCat.error} />
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : q.data && q.data.items.length === 0 ? <EmptyState title="No products yet" hint="Add the products and services you sell so quotations and invoices can use them." /> : q.data && (
        <>
          <Table>
            <thead><tr><Th>SKU</Th><Th>Name</Th><Th>Category</Th><Th className="text-right">Price</Th><Th>GST</Th><Th className="text-right">Stock</Th><Th /></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {q.data.items.map((p) => {
                const low = p.trackStock && Number(p.stockQty) <= Number(p.reorderLevel);
                return (
                  <tr key={p.id}>
                    <Td>{p.sku}</Td><Td className="font-medium">{p.name}{p.type === 'SERVICE' && <span className="ml-2"><Badge>Service</Badge></span>}</Td><Td>{p.category?.name ?? '—'}</Td>
                    <Td className="text-right">{inr(p.price)}</Td><Td>{Number(p.taxRate)}%</Td>
                    <Td className="text-right">{p.trackStock ? <span className={low ? 'font-semibold text-red-600' : ''}>{Number(p.stockQty)} {p.unit}{low && <AlertTriangle className="ml-1 inline h-3.5 w-3.5" />}</span> : '—'}</Td>
                    <Td className="text-right"><div className="flex justify-end gap-1">
                      {can('product:update') && <Button variant="ghost" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)}><Pencil className="h-4 w-4" /></Button>}
                      {can('product:delete') && <Button variant="ghost" aria-label={`Delete ${p.name}`} onClick={() => confirm(`Delete ${p.name}?`) && del.mutate(p.id)}><Trash2 className="h-4 w-4" /></Button>}
                    </div></Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>
      )}
      {can('product:create') && (
        <Card className="mt-8" title="Categories">
          <div className="flex flex-wrap gap-2">
            {cats.data?.map((c) => <Badge key={c.id} tone="blue">{c.name}{can('product:delete') && <button aria-label={`Delete category ${c.name}`} className="ml-1" onClick={() => confirm(`Delete category ${c.name}?`) && delCat.mutate(c.id)}>×</button>}</Badge>)}
            {cats.data?.length === 0 && <span className="text-sm text-slate-500">No categories yet.</span>}
          </div>
          <form className="mt-3 flex max-w-sm gap-2" onSubmit={(e) => { e.preventDefault(); if (catName.trim().length >= 2) addCat.mutate(); }}>
            <Input aria-label="New category name" placeholder="New category" value={catName} onChange={(e) => setCatName(e.target.value)} /><Button type="submit" variant="secondary" loading={addCat.isPending}>Add</Button>
          </form>
        </Card>
      )}
      {editing && <ProductModal open onClose={() => setEditing(null)} product={editing === 'new' ? undefined : editing} categories={cats.data ?? []} />}
    </>
  );
}

/* -------------------------------- Inventory -------------------------------- */

interface Summary { trackedProducts: number; lowStockCount: number; stockValue: string; lowStock: { id: string; sku: string; name: string; unit: string; stockQty: string; reorderLevel: string }[] }
interface Movement { id: string; type: string; quantity: string; balanceAfter: string; reason: string | null; createdAt: string; product: { id: string; name: string; sku: string; unit: string } }

const adjustSchema = z.object({
  productId: z.string().min(1, 'Choose a product'),
  quantity: z.string().regex(/^-?\d{1,11}(\.\d{1,3})?$/, 'Signed number, e.g. 5 or -2'),
  reason: z.string().min(3, 'Give a reason').max(200),
});

export function InventoryPage() {
  const { can, companyId } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const products = useProducts();
  const sum = useQuery({ queryKey: ['inventory', 'summary', companyId], queryFn: () => api.get<Summary>('/inventory/summary') });
  const moves = useQuery({ queryKey: ['inventory', 'moves', companyId, page], queryFn: () => api.get<Paged<Movement>>(`/inventory/movements?page=${page}&pageSize=25`) });
  const { register, handleSubmit, reset, formState } = useForm<z.infer<typeof adjustSchema>>({ resolver: zodResolver(adjustSchema), defaultValues: { productId: '', quantity: '', reason: '' } });
  const adjust = useMutation({
    mutationFn: (v: z.infer<typeof adjustSchema>) => api.post('/inventory/adjust', v),
    onSuccess: () => { reset(); setOpen(false); qc.invalidateQueries({ queryKey: ['inventory'] }); qc.invalidateQueries({ queryKey: ['products'] }); qc.invalidateQueries({ queryKey: ['products-all'] }); },
  });
  return (
    <>
      <PageHeader title="Inventory" subtitle="Stock levels, movements and low-stock alerts" actions={can('inventory:create') && <Button onClick={() => setOpen(true)}><SlidersHorizontal className="h-4 w-4" /> Adjust stock</Button>} />
      {sum.isLoading ? <Spinner /> : sum.error || !sum.data ? <ErrorBox error={sum.error} /> : (
        <>
          <div className="grid gap-4 sm:grid-cols-3"><Kpi label="Tracked products" value={sum.data.trackedProducts} /><Kpi label="Low stock" value={sum.data.lowStockCount} hint="At or below reorder level" /><Kpi label="Stock value (at cost)" value={inr(sum.data.stockValue)} /></div>
          {sum.data.lowStock.length > 0 && (
            <Card className="mt-6" title="Needs reordering">
              <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                {sum.data.lowStock.map((p) => <li key={p.id} className="flex justify-between py-2"><span>{p.sku} · {p.name}</span><span className="font-medium text-red-600">{Number(p.stockQty)} {p.unit} <span className="font-normal text-slate-500">(reorder at {Number(p.reorderLevel)})</span></span></li>)}
              </ul>
            </Card>
          )}
        </>
      )}
      <h2 className="mt-8 mb-3 text-lg font-semibold">Stock movements</h2>
      {moves.isLoading ? <Spinner /> : moves.error ? <ErrorBox error={moves.error} /> : moves.data && moves.data.items.length === 0 ? <EmptyState title="No stock movements yet" /> : moves.data && (
        <>
          <Table>
            <thead><tr><Th>When</Th><Th>Product</Th><Th>Type</Th><Th className="text-right">Change</Th><Th className="text-right">Balance</Th><Th>Reason</Th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {moves.data.items.map((m) => (
                <tr key={m.id}><Td>{dateTimeFmt(m.createdAt)}</Td><Td>{m.product.sku} · {m.product.name}</Td><Td><Badge tone={m.type === 'IN' ? 'green' : m.type === 'OUT' ? 'amber' : 'violet'}>{m.type}</Badge></Td>
                  <Td className={`text-right font-medium ${Number(m.quantity) < 0 ? 'text-red-600' : 'text-emerald-600'}`}>{Number(m.quantity) > 0 ? '+' : ''}{Number(m.quantity)}</Td><Td className="text-right">{Number(m.balanceAfter)}</Td><Td>{m.reason ?? '—'}</Td></tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={moves.data.page} pageSize={moves.data.pageSize} total={moves.data.total} onPage={setPage} />
        </>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Adjust stock">
        <form className="space-y-4" onSubmit={handleSubmit((v) => adjust.mutate(v))}>
          <ErrorBox error={adjust.error} />
          <Field label="Product" error={formState.errors.productId?.message}><Select {...register('productId')}><option value="">Select…</option>{products.data?.items.filter((p) => p.trackStock).map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.name} ({Number(p.stockQty)})</option>)}</Select></Field>
          <Field label="Quantity change" hint="Positive adds stock, negative removes it" error={formState.errors.quantity?.message}><Input inputMode="decimal" {...register('quantity')} /></Field>
          <Field label="Reason" error={formState.errors.reason?.message}><Input {...register('reason')} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" loading={adjust.isPending}>Apply</Button></div>
        </form>
      </Modal>
    </>
  );
}

/* -------------------------------- Suppliers -------------------------------- */

interface Supplier { id: string; name: string; email: string | null; phone: string | null; gstin: string | null; address: string | null }
const supplierSchema = z.object({ name: z.string().min(2, 'Name is required'), email: z.union([z.literal(''), z.string().email('Invalid email')]), phone: z.string(), gstin: z.string().max(20), address: z.string().max(500) });

export function SuppliersPage() {
  const { can, companyId } = useAuth();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null);
  const q = useQuery({ queryKey: ['suppliers', companyId], queryFn: () => api.get<Supplier[]>('/suppliers') });
  const sup = editing && editing !== 'new' ? editing : undefined;
  const { register, handleSubmit, formState } = useForm<z.infer<typeof supplierSchema>>({
    resolver: zodResolver(supplierSchema),
    values: { name: sup?.name ?? '', email: sup?.email ?? '', phone: sup?.phone ?? '', gstin: sup?.gstin ?? '', address: sup?.address ?? '' },
  });
  const save = useMutation({
    mutationFn: (v: z.infer<typeof supplierSchema>) => (sup ? api.patch(`/suppliers/${sup.id}`, clean(v)) : api.post('/suppliers', clean(v))),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['suppliers'] }); setEditing(null); },
  });
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/suppliers/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['suppliers'] }) });
  return (
    <>
      <PageHeader title="Suppliers" subtitle="Vendors you buy from" actions={can('supplier:create') && <Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> New supplier</Button>} />
      <ErrorBox error={del.error} />
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : q.data && q.data.length === 0 ? <EmptyState title="No suppliers yet" /> : (
        <Table>
          <thead><tr><Th>Name</Th><Th>Contact</Th><Th>GSTIN</Th><Th /></tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {q.data?.map((s) => (
              <tr key={s.id}><Td className="font-medium">{s.name}</Td><Td>{s.email ?? '—'}<div className="text-xs text-slate-500">{s.phone}</div></Td><Td>{s.gstin ?? '—'}</Td>
                <Td className="text-right"><div className="flex justify-end gap-1">
                  {can('supplier:update') && <Button variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => setEditing(s)}><Pencil className="h-4 w-4" /></Button>}
                  {can('supplier:delete') && <Button variant="ghost" aria-label={`Delete ${s.name}`} onClick={() => confirm(`Delete ${s.name}?`) && del.mutate(s.id)}><Trash2 className="h-4 w-4" /></Button>}
                </div></Td></tr>
            ))}
          </tbody>
        </Table>
      )}
      <Modal open={!!editing} onClose={() => setEditing(null)} title={sup ? 'Edit supplier' : 'New supplier'}>
        <form className="space-y-4" onSubmit={handleSubmit((v) => save.mutate(v))}>
          <ErrorBox error={save.error} />
          <Field label="Name *" error={formState.errors.name?.message}><Input {...register('name')} /></Field>
          <div className="grid gap-4 sm:grid-cols-2"><Field label="Email" error={formState.errors.email?.message}><Input {...register('email')} /></Field><Field label="Phone"><Input {...register('phone')} /></Field></div>
          <Field label="GSTIN"><Input {...register('gstin')} /></Field>
          <Field label="Address"><Input {...register('address')} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" loading={save.isPending}>Save</Button></div>
        </form>
      </Modal>
    </>
  );
}

/* ----------------------------- Purchase orders ----------------------------- */

interface POItem { id: string; quantity: string; unitCost: string; product: { id: string; name: string; sku: string; unit: string } }
interface PO { id: string; number: string; status: string; total: string; orderDate: string; expectedDate: string | null; notes: string | null; supplier: { id: string; name: string }; items: POItem[] }
interface POLine { productId: string; quantity: string; unitCost: string }

function PODetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { can, companyId } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['po', companyId, id], queryFn: () => api.get<PO>(`/purchase-orders/${id}`) });
  const refresh = () => { ['purchase-orders', 'po', 'inventory', 'products', 'products-all'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); };
  const act = useMutation({ mutationFn: (a: string) => api.post(`/purchase-orders/${id}/${a}`), onSuccess: refresh });
  const del = useMutation({ mutationFn: () => api.delete(`/purchase-orders/${id}`), onSuccess: () => { refresh(); onClose(); } });
  const po = q.data;
  return (
    <Modal open onClose={onClose} title={po ? `Purchase order ${po.number}` : 'Purchase order'} wide>
      {q.isLoading ? <Spinner /> : !po ? <ErrorBox error={q.error} /> : (
        <div className="space-y-4">
          <ErrorBox error={act.error ?? del.error} />
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{po.supplier.name} · ordered {dateFmt(po.orderDate)}</span><Badge tone={statusTone(po.status)}>{po.status}</Badge></div>
          <Table>
            <thead><tr><Th>Product</Th><Th>Qty</Th><Th>Unit cost</Th><Th className="text-right">Amount</Th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {po.items.map((i) => <tr key={i.id}><Td>{i.product.sku} · {i.product.name}</Td><Td>{Number(i.quantity)} {i.product.unit}</Td><Td>{inr(i.unitCost)}</Td><Td className="text-right">{inr(Number(i.quantity) * Number(i.unitCost))}</Td></tr>)}
            </tbody>
          </Table>
          <p className="text-right text-base font-semibold">Total {inr(po.total)}</p>
          <div className="flex flex-wrap justify-end gap-2">
            {po.status === 'DRAFT' && can('purchase:approve') && <Button loading={act.isPending} onClick={() => act.mutate('order')}>Approve & place order</Button>}
            {po.status === 'ORDERED' && can('purchase:update') && <Button loading={act.isPending} onClick={() => confirm('Mark as received and add the stock?') && act.mutate('receive')}>Receive stock</Button>}
            {(po.status === 'DRAFT' || po.status === 'ORDERED') && can('purchase:update') && <Button variant="secondary" onClick={() => confirm('Cancel this order?') && act.mutate('cancel')}>Cancel order</Button>}
            {po.status === 'DRAFT' && can('purchase:delete') && <Button variant="danger" loading={del.isPending} onClick={() => confirm('Delete this draft?') && del.mutate()}><Trash2 className="h-4 w-4" /></Button>}
          </div>
        </div>
      )}
    </Modal>
  );
}

export function PurchaseOrdersPage() {
  const { can, companyId } = useAuth();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const [supplierId, setSupplierId] = useState('');
  const [lines, setLines] = useState<POLine[]>([{ productId: '', quantity: '1', unitCost: '' }]);
  const [formError, setFormError] = useState<string | null>(null);
  const products = useProducts();
  const suppliers = useQuery({ queryKey: ['suppliers', companyId], queryFn: () => api.get<Supplier[]>('/suppliers'), enabled: can('supplier:read') });
  const q = useQuery({ queryKey: ['purchase-orders', companyId, page, status], queryFn: () => api.get<Paged<Omit<PO, 'items'>>>(`/purchase-orders?page=${page}${status ? `&status=${status}` : ''}`) });
  const create = useMutation({
    mutationFn: () => api.post<PO>('/purchase-orders', { supplierId, items: lines }),
    onSuccess: (po) => { qc.invalidateQueries({ queryKey: ['purchase-orders'] }); setOpen(false); setLines([{ productId: '', quantity: '1', unitCost: '' }]); setSupplierId(''); setDetail(po.id); },
  });
  const submit = () => {
    if (!supplierId) return setFormError('Choose a supplier');
    for (const [i, l] of lines.entries()) {
      if (!l.productId) return setFormError(`Line ${i + 1}: choose a product`);
      if (!/^\d{1,11}(\.\d{1,3})?$/.test(l.quantity) || Number(l.quantity) <= 0) return setFormError(`Line ${i + 1}: enter a quantity above zero`);
      if (!/^\d{1,12}(\.\d{1,2})?$/.test(l.unitCost)) return setFormError(`Line ${i + 1}: enter a unit cost`);
    }
    setFormError(null);
    create.mutate();
  };
  const setLine = (i: number, patch: Partial<POLine>) => setLines(lines.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  return (
    <>
      <PageHeader title="Purchasing" subtitle="Purchase orders: draft, approve, receive into stock" actions={can('purchase:create') && <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> New purchase order</Button>} />
      <div className="mb-4 max-w-xs"><Select aria-label="Filter by status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{['DRAFT', 'ORDERED', 'RECEIVED', 'CANCELLED'].map((s) => <option key={s}>{s}</option>)}</Select></div>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : q.data && q.data.items.length === 0 ? <EmptyState title="No purchase orders yet" /> : q.data && (
        <>
          <Table>
            <thead><tr><Th>Number</Th><Th>Supplier</Th><Th>Status</Th><Th>Ordered</Th><Th className="text-right">Total</Th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {q.data.items.map((p) => <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50"><Td><button className="font-medium text-blue-600 hover:underline" onClick={() => setDetail(p.id)}>{p.number}</button></Td><Td>{p.supplier.name}</Td><Td><Badge tone={statusTone(p.status)}>{p.status}</Badge></Td><Td>{dateFmt(p.orderDate)}</Td><Td className="text-right">{inr(p.total)}</Td></tr>)}
            </tbody>
          </Table>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>
      )}
      {detail && <PODetail id={detail} onClose={() => setDetail(null)} />}
      <Modal open={open} onClose={() => setOpen(false)} title="New purchase order" wide>
        <div className="space-y-4">
          <ErrorBox error={create.error} />
          {formError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{formError}</div>}
          <Field label="Supplier *"><Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">Select…</option>{suppliers.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-12 gap-2" role="group" aria-label={`Line ${i + 1}`}>
              <Select aria-label={`Line ${i + 1} product`} className="col-span-6" value={l.productId} onChange={(e) => { const p = products.data?.items.find((x) => x.id === e.target.value); setLine(i, { productId: e.target.value, ...(p && !l.unitCost ? { unitCost: Number((p as Product).costPrice ?? 0).toFixed(2) } : {}) }); }}><option value="">Product…</option>{products.data?.items.filter((p) => p.type === 'PRODUCT').map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.name}</option>)}</Select>
              <Input aria-label={`Line ${i + 1} quantity`} className="col-span-2" inputMode="decimal" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} />
              <Input aria-label={`Line ${i + 1} unit cost`} className="col-span-3" inputMode="decimal" placeholder="Unit cost" value={l.unitCost} onChange={(e) => setLine(i, { unitCost: e.target.value })} />
              <Button type="button" variant="ghost" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, idx) => idx !== i))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button type="button" variant="secondary" onClick={() => setLines([...lines, { productId: '', quantity: '1', unitCost: '' }])}><Plus className="h-4 w-4" /> Add line</Button>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button loading={create.isPending} onClick={submit}>Create draft</Button></div>
        </div>
      </Modal>
    </>
  );
}
