import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN, Harness, PASSWORD, createHarness } from './helpers';

let h: Harness;
let A: string;
let B: string;
let admin: string;
let fin: string;
let mgr: string;
let exec: string;
let custIntra: string; // same state as the company (33)
let custInter: string; // different state (29)
let custNone: string; // no state information
let widget: string; // tracked product, 18% GST
let service: string; // untracked service, 0%
const year = new Date().getFullYear();

const mkUser = async (email: string, roleKey: string, companyId: string) => {
  const res = await h.as(admin).post('/admin/users').send({ name: email.split('@')[0], email, password: PASSWORD, roleKey, companyId });
  expect(res.status).toBe(201);
};

beforeAll(async () => {
  h = await createHarness();
  admin = (await h.login(ADMIN.email, ADMIN.password)).token;
  A = (await h.as(admin).post('/companies').send({ name: 'ERP Co', slug: 'erp-co', stateCode: '33', gstin: '33AAAAA0000A1Z5' })).body.id;
  B = (await h.as(admin).post('/companies').send({ name: 'Other Co', slug: 'other-co' })).body.id;
  await mkUser('fin@erp.example', 'finance_manager', A);
  await mkUser('mgr@erp.example', 'sales_manager', A);
  await mkUser('exec@erp.example', 'sales_executive', A);
  fin = (await h.login('fin@erp.example')).token;
  mgr = (await h.login('mgr@erp.example')).token;
  exec = (await h.login('exec@erp.example')).token;

  custIntra = (await h.as(admin, A).post('/customers').send({ name: 'Local Customer', stateCode: '33' })).body.id;
  custInter = (await h.as(admin, A).post('/customers').send({ name: 'Bangalore Customer', gstin: '29BBBBB1111B1Z5' })).body.id;
  custNone = (await h.as(admin, A).post('/customers').send({ name: 'No State Customer' })).body.id;

  const w = await h.as(fin, A).post('/products').send({ sku: 'W-1', name: 'Widget', price: '100.00', costPrice: '60.00', taxRate: '18', hsnCode: '8471', openingStock: '10', reorderLevel: '3' });
  expect(w.status).toBe(201);
  widget = w.body.id;
  service = (await h.as(fin, A).post('/products').send({ sku: 'S-1', name: 'Consulting', type: 'SERVICE', price: '5000', taxRate: '0' })).body.id;
});
afterAll(() => h.close());

const stock = async (id: string) => Number((await h.as(fin, A).get(`/products/${id}`)).body.stockQty);
const invoiceBody = (customerId: string, items: object[], dueDate = new Date(Date.now() + 15 * 86_400_000).toISOString()) => ({ customerId, dueDate, items });

describe('permissions', () => {
  it('limits ERP access by role', async () => {
    expect((await h.as(exec, A).get('/invoices')).status).toBe(200);
    expect((await h.as(exec, A).post('/invoices').send(invoiceBody(custIntra, [{ description: 'x', quantity: '1', unitPrice: '1' }]))).status).toBe(403);
    expect((await h.as(exec, A).get('/expenses')).status).toBe(403);
    expect((await h.as(exec, A).get('/finance/summary')).status).toBe(403);
    expect((await h.as(exec, A).post('/products').send({ sku: 'X', name: 'Nope' })).status).toBe(403);
    expect((await h.as(mgr, A).get('/finance/summary')).status).toBe(403);
    expect((await h.as(fin, A).get('/finance/summary')).status).toBe(200);
  });

  it('keeps products, invoices and customers isolated per company', async () => {
    const foreign = await h.as(admin, B).post('/products').send({ sku: 'F-1', name: 'Foreign', price: '10' });
    expect((await h.as(fin, A).get(`/products/${foreign.body.id}`)).status).toBe(404);
    const bad = await h.as(fin, A).post('/invoices').send(invoiceBody(custIntra, [{ productId: foreign.body.id, description: 'x', quantity: '1', unitPrice: '10' }]));
    expect(bad.status).toBe(400);
    const foreignCustomer = await h.as(admin, B).post('/customers').send({ name: 'B customer' });
    expect((await h.as(fin, A).post('/invoices').send(invoiceBody(foreignCustomer.body.id, [{ description: 'x', quantity: '1', unitPrice: '10' }]))).status).toBe(400);
    expect((await h.as(fin, B).get('/products')).status).toBe(403);
  });
});

describe('catalogue', () => {
  it('enforces unique SKUs per company and tracks opening stock', async () => {
    expect((await h.as(fin, A).post('/products').send({ sku: 'W-1', name: 'Dup' })).status).toBe(409);
    expect(await stock(widget)).toBe(10);
    const moves = await h.as(fin, A).get(`/inventory/movements?productId=${widget}`);
    expect(moves.body.items[0]).toMatchObject({ type: 'IN', reason: 'Opening stock' });
    // the same SKU is free in another company
    expect((await h.as(admin, B).post('/products').send({ sku: 'W-1', name: 'Widget B' })).status).toBe(201);
  });

  it('does not track stock for services and validates money', async () => {
    const s = await h.as(fin, A).get(`/products/${service}`);
    expect(s.body.trackStock).toBe(false);
    expect((await h.as(fin, A).post('/products').send({ sku: 'BAD', name: 'Bad', price: '1.234' })).status).toBe(400);
    expect((await h.as(fin, A).post('/products').send({ sku: 'BAD', name: 'Bad', taxRate: '101' })).status).toBe(400);
  });

  it('adjusts stock with a reason and refuses negative balances', async () => {
    expect((await h.as(fin, A).post('/inventory/adjust').send({ productId: widget, quantity: '2', reason: 'Found in store' })).status).toBe(201);
    expect(await stock(widget)).toBe(12);
    expect((await h.as(fin, A).post('/inventory/adjust').send({ productId: widget, quantity: '-100', reason: 'Too much' })).status).toBe(400);
    expect((await h.as(fin, A).post('/inventory/adjust').send({ productId: widget, quantity: '-2', reason: 'Damaged' })).status).toBe(201);
    expect(await stock(widget)).toBe(10);
    expect((await h.as(fin, A).post('/inventory/adjust').send({ productId: service, quantity: '1', reason: 'Service' })).status).toBe(400);
  });

  it('reports low stock', async () => {
    const low = await h.as(fin, A).post('/products').send({ sku: 'L-1', name: 'Low item', openingStock: '2', reorderLevel: '5', costPrice: '10' });
    expect(low.status).toBe(201);
    const sum = await h.as(fin, A).get('/inventory/summary');
    expect(sum.body.lowStock.map((p: { sku: string }) => p.sku)).toContain('L-1');
    expect(sum.body.lowStock.map((p: { sku: string }) => p.sku)).not.toContain('W-1');
    expect(sum.body.stockValue).toBe('620.00'); // 10 × 60 + 2 × 10
  });
});

describe('GST and invoice maths', () => {
  it('calculates discounts and tax with exact decimals', async () => {
    const res = await h.as(fin, A).post('/invoices').send(invoiceBody(custIntra, [{ productId: widget, description: 'Widget', quantity: '3', unitPrice: '100.00', discountPct: '10' }]));
    expect(res.status).toBe(201);
    expect(res.body.number).toBeNull();
    expect(res.body.subtotal).toBe('300');
    expect(res.body.discountTotal).toBe('30');
    expect(res.body.taxTotal).toBe('48.6'); // 270 × 18%
    expect(res.body.total).toBe('318.6');
    expect(res.body.items[0].hsnCode).toBe('8471');
    expect(res.body.items[0].taxRate).toBe('18');
  });

  it('does not suffer floating-point drift', async () => {
    const res = await h.as(fin, A).post('/invoices').send(invoiceBody(custNone, [
      { description: 'a', quantity: '1', unitPrice: '0.10' }, { description: 'b', quantity: '1', unitPrice: '0.20' },
    ]));
    expect(res.body.total).toBe('0.3');
  });

  it('splits CGST/SGST within a state and IGST across states, and never guesses', async () => {
    const line = [{ description: 'Svc', quantity: '1', unitPrice: '1000', taxRate: '18' }];
    const intra = await h.as(fin, A).post('/invoices').send(invoiceBody(custIntra, line));
    expect(intra.body.gstType).toBe('INTRA');
    expect(intra.body.gst).toEqual({ cgst: '90.00', sgst: '90.00', igst: '0.00' });
    const inter = await h.as(fin, A).post('/invoices').send(invoiceBody(custInter, line));
    expect(inter.body.gstType).toBe('INTER'); // state derived from the customer's GSTIN
    expect(inter.body.gst).toEqual({ cgst: '0.00', sgst: '0.00', igst: '180.00' });
    const none = await h.as(fin, A).post('/invoices').send(invoiceBody(custNone, line));
    expect(none.body.gstType).toBe('UNSPECIFIED');
    expect(none.body.gst.cgst).toBeNull();
    expect(none.body.taxTotal).toBe('180');
  });

  it('rounds each line half-up to paise', async () => {
    const res = await h.as(fin, A).post('/invoices').send(invoiceBody(custNone, [{ description: 'r', quantity: '1', unitPrice: '0.05', taxRate: '10' }]));
    expect(res.body.taxTotal).toBe('0.01'); // 0.005 rounds up
  });

  it('validates line input', async () => {
    const bad = (items: object[]) => h.as(fin, A).post('/invoices').send(invoiceBody(custIntra, items));
    expect((await bad([])).status).toBe(400);
    expect((await bad([{ description: 'x', quantity: '0', unitPrice: '10' }])).status).toBe(400);
    expect((await bad([{ description: 'x', quantity: '1', unitPrice: '-5' }])).status).toBe(400);
    expect((await bad([{ description: 'x', quantity: '1', unitPrice: '10', discountPct: '120' }])).status).toBe(400);
  });
});

describe('invoice lifecycle', () => {
  let inv1: string;
  let inv2: string;

  it('assigns gapless numbers and removes stock when issued', async () => {
    const before = await stock(widget);
    inv1 = (await h.as(fin, A).post('/invoices').send(invoiceBody(custIntra, [{ productId: widget, description: 'Widget', quantity: '4', unitPrice: '100', taxRate: '18' }]))).body.id;
    const discarded = (await h.as(fin, A).post('/invoices').send(invoiceBody(custIntra, [{ description: 'draft', quantity: '1', unitPrice: '1' }]))).body.id;
    await h.as(fin, A).delete(`/invoices/${discarded}`).expect(204);

    const issued = await h.as(fin, A).post(`/invoices/${inv1}/issue`);
    expect(issued.status).toBe(200);
    expect(issued.body.number).toBe(`INV-${year}-0001`);
    expect(issued.body.status).toBe('ISSUED');
    expect(await stock(widget)).toBe(before - 4);

    inv2 = (await h.as(fin, A).post('/invoices').send(invoiceBody(custIntra, [{ description: 'Consulting', productId: service, quantity: '1', unitPrice: '5000' }]))).body.id;
    expect((await h.as(fin, A).post(`/invoices/${inv2}/issue`)).body.number).toBe(`INV-${year}-0002`);
    expect((await h.as(fin, A).post(`/invoices/${inv1}/issue`)).status).toBe(409);
  });

  it('freezes issued invoices', async () => {
    expect((await h.as(fin, A).patch(`/invoices/${inv1}`).send({ notes: 'edit' })).status).toBe(409);
    expect((await h.as(fin, A).delete(`/invoices/${inv1}`)).status).toBe(409);
  });

  it('refuses to issue when stock is short and leaves the draft untouched', async () => {
    const available = await stock(widget);
    const draft = (await h.as(fin, A).post('/invoices').send(invoiceBody(custIntra, [
      { productId: widget, description: 'Widget', quantity: String(available + 1), unitPrice: '100' },
    ]))).body.id;
    const res = await h.as(fin, A).post(`/invoices/${draft}/issue`);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Insufficient stock/);
    const after = await h.as(fin, A).get(`/invoices/${draft}`);
    expect(after.body.status).toBe('DRAFT');
    expect(after.body.number).toBeNull();
    expect(await stock(widget)).toBe(available);
  });

  it('records partial and full payments and rejects overpayment', async () => {
    const total = Number((await h.as(fin, A).get(`/invoices/${inv1}`)).body.total); // 400 + 72 = 472
    expect(total).toBe(472);
    expect((await h.as(fin, A).post(`/invoices/${inv1}/payments`).send({ amount: '500' })).status).toBe(400);
    expect((await h.as(fin, A).post(`/invoices/${inv1}/payments`).send({ amount: '0' })).status).toBe(400);
    const p1 = await h.as(fin, A).post(`/invoices/${inv1}/payments`).send({ amount: '200.50', method: 'UPI', reference: 'UTR123' });
    expect(p1.status).toBe(201);
    expect(p1.body.status).toBe('PARTIALLY_PAID');
    expect(p1.body.balance).toBe('271.50');
    expect((await h.as(fin, A).post(`/invoices/${inv1}/payments`).send({ amount: '271.51' })).status).toBe(400);
    const p2 = await h.as(fin, A).post(`/invoices/${inv1}/payments`).send({ amount: '271.50' });
    expect(p2.body.status).toBe('PAID');
    expect(p2.body.balance).toBe('0.00');
    expect((await h.as(fin, A).post(`/invoices/${inv1}/payments`).send({ amount: '1' })).status).toBe(409);
    expect((await h.as(fin, A).post(`/invoices/${inv1}/void`)).status).toBe(409);
  });

  it('lets only permitted roles record payments, and can reverse one', async () => {
    expect((await h.as(exec, A).post(`/invoices/${inv2}/payments`).send({ amount: '10' })).status).toBe(403);
    const paid = await h.as(fin, A).post(`/invoices/${inv2}/payments`).send({ amount: '1000' });
    expect(paid.body.status).toBe('PARTIALLY_PAID');
    await h.as(fin, A).delete(`/invoices/${inv2}/payments/${paid.body.payments[0].id}`).expect(200);
    const after = await h.as(fin, A).get(`/invoices/${inv2}`);
    expect(after.body.status).toBe('ISSUED');
    expect(after.body.amountPaid).toBe('0');
  });

  it('voids an unpaid invoice and restores stock', async () => {
    const before = await stock(widget);
    const id = (await h.as(fin, A).post('/invoices').send(invoiceBody(custIntra, [{ productId: widget, description: 'Widget', quantity: '2', unitPrice: '100' }]))).body.id;
    await h.as(fin, A).post(`/invoices/${id}/issue`).expect(200);
    expect(await stock(widget)).toBe(before - 2);
    const voided = await h.as(fin, A).post(`/invoices/${id}/void`);
    expect(voided.body.status).toBe('VOID');
    expect(await stock(widget)).toBe(before);
    expect((await h.as(fin, A).post(`/invoices/${id}/payments`).send({ amount: '1' })).status).toBe(409);
  });

  it('exports invoices as CSV', async () => {
    const csv = await h.as(fin, A).get('/invoices/export');
    expect(csv.status).toBe(200);
    expect(csv.text.split('\n')[0]).toContain('number,customer');
    expect(csv.text).toContain(`INV-${year}-0001`);
    expect((await h.as(exec, A).get('/invoices/export')).status).toBe(403);
  });
});

describe('quotations', () => {
  let qid: string;

  it('runs the approval workflow with role checks', async () => {
    const created = await h.as(exec, A).post('/quotations').send({ customerId: custIntra, items: [{ productId: widget, description: 'Widget', quantity: '2', unitPrice: '100', taxRate: '18' }] });
    expect(created.status).toBe(201);
    expect(created.body.number).toBe(`QT-${year}-0001`);
    expect(created.body.total).toBe('236');
    qid = created.body.id;

    expect((await h.as(exec, A).post(`/quotations/${qid}/approve`)).status).toBe(403);
    expect((await h.as(mgr, A).post(`/quotations/${qid}/approve`)).status).toBe(409); // not submitted yet
    expect((await h.as(exec, A).post(`/quotations/${qid}/submit`)).body.status).toBe('PENDING_APPROVAL');
    expect((await h.as(exec, A).patch(`/quotations/${qid}`).send({ notes: 'late edit' })).status).toBe(409);
    expect((await h.as(exec, A).post(`/quotations/${qid}/convert`)).status).toBe(403);
    const approved = await h.as(mgr, A).post(`/quotations/${qid}/approve`);
    expect(approved.body.status).toBe('APPROVED');
    expect(approved.body.approvedAt).toBeTruthy();
  });

  it('only shows executives their own quotations', async () => {
    const other = await h.as(mgr, A).post('/quotations').send({ customerId: custIntra, items: [{ description: 'Mgr quote', quantity: '1', unitPrice: '10' }] });
    const list = await h.as(exec, A).get('/quotations');
    const ids = list.body.items.map((q: { id: string }) => q.id);
    expect(ids).toContain(qid);
    expect(ids).not.toContain(other.body.id);
    expect((await h.as(exec, A).get(`/quotations/${other.body.id}`)).status).toBe(404);
    expect((await h.as(mgr, A).get('/quotations')).body.total).toBeGreaterThanOrEqual(2);
  });

  it('rejected quotations can be edited and resubmitted', async () => {
    const q = await h.as(exec, A).post('/quotations').send({ customerId: custIntra, items: [{ description: 'Retry', quantity: '1', unitPrice: '10' }] });
    await h.as(exec, A).post(`/quotations/${q.body.id}/submit`).expect(200);
    expect((await h.as(mgr, A).post(`/quotations/${q.body.id}/reject`)).body.status).toBe('REJECTED');
    const edited = await h.as(exec, A).patch(`/quotations/${q.body.id}`).send({ items: [{ description: 'Retry', quantity: '2', unitPrice: '10' }] });
    expect(edited.body.status).toBe('DRAFT');
    expect(edited.body.total).toBe('20');
    await h.as(mgr, A).delete(`/quotations/${q.body.id}`).expect(204);
  });

  it('converts an approved quotation to a draft invoice exactly once', async () => {
    const res = await h.as(mgr, A).post(`/quotations/${qid}/convert`).send({ dueInDays: 30 });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('DRAFT');
    expect(res.body.total).toBe('236');
    expect(res.body.quotationId).toBe(qid);
    expect(res.body.items[0].hsnCode).toBe('8471');
    expect((await h.as(mgr, A).post(`/quotations/${qid}/convert`)).status).toBe(409);
    expect((await h.as(mgr, A).get(`/quotations/${qid}`)).body.status).toBe('CONVERTED');
    // deleting the draft invoice re-opens the quotation
    await h.as(fin, A).delete(`/invoices/${res.body.id}`).expect(204);
    expect((await h.as(mgr, A).get(`/quotations/${qid}`)).body.status).toBe('APPROVED');
  });
});

describe('purchasing', () => {
  it('orders, approves and receives stock, updating cost price', async () => {
    const supplier = await h.as(fin, A).post('/suppliers').send({ name: 'Acme Supplies', gstin: '33CCCCC2222C1Z5' });
    expect(supplier.status).toBe(201);
    const before = await stock(widget);
    const po = await h.as(fin, A).post('/purchase-orders').send({ supplierId: supplier.body.id, items: [{ productId: widget, quantity: '5', unitCost: '62.50' }] });
    expect(po.status).toBe(201);
    expect(po.body.number).toBe(`PO-${year}-0001`);
    expect(po.body.total).toBe('312.5');
    expect((await h.as(fin, A).post(`/purchase-orders/${po.body.id}/receive`)).status).toBe(409); // must be ordered first
    expect((await h.as(exec, A).post(`/purchase-orders/${po.body.id}/order`)).status).toBe(403);
    expect((await h.as(fin, A).post(`/purchase-orders/${po.body.id}/order`)).body.status).toBe('ORDERED');
    expect((await h.as(fin, A).patch(`/purchase-orders/${po.body.id}`).send({ notes: 'late' })).status).toBe(409);
    const received = await h.as(fin, A).post(`/purchase-orders/${po.body.id}/receive`);
    expect(received.body.status).toBe('RECEIVED');
    expect(await stock(widget)).toBe(before + 5);
    expect((await h.as(fin, A).get(`/products/${widget}`)).body.costPrice).toBe('62.5');
    expect((await h.as(fin, A).post(`/purchase-orders/${po.body.id}/receive`)).status).toBe(409);
    expect((await h.as(fin, A).post(`/purchase-orders/${po.body.id}/cancel`)).status).toBe(409);
  });

  it('rejects suppliers and products from other companies', async () => {
    const foreignSupplier = await h.as(admin, B).post('/suppliers').send({ name: 'Foreign supplier' });
    const res = await h.as(fin, A).post('/purchase-orders').send({ supplierId: foreignSupplier.body.id, items: [{ productId: widget, quantity: '1', unitCost: '1' }] });
    expect(res.status).toBe(400);
  });
});

describe('finance', () => {
  it('computes income, expenses, receivables and aging from real records', async () => {
    // an overdue invoice: issued with a due date 45 days ago, nothing paid
    const overdue = (await h.as(fin, A).post('/invoices').send(invoiceBody(custNone, [{ description: 'Old work', quantity: '1', unitPrice: '1000' }], new Date(Date.now() - 45 * 86_400_000).toISOString()))).body.id;
    await h.as(fin, A).post(`/invoices/${overdue}/issue`).expect(200);
    const listed = await h.as(fin, A).get('/invoices?overdue=true');
    expect(listed.body.items.map((i: { id: string }) => i.id)).toContain(overdue);
    expect(listed.body.items.every((i: { isOverdue: boolean }) => i.isOverdue)).toBe(true);

    expect((await h.as(fin, A).post('/expenses').send({ category: 'Rent', description: 'Office rent', amount: '2000.00', vendor: 'Landlord' })).status).toBe(201);
    expect((await h.as(fin, A).post('/expenses').send({ category: 'Utilities', description: 'Power bill', amount: '500.50', status: 'UNPAID' })).status).toBe(201);
    expect((await h.as(fin, A).post('/expenses').send({ category: 'Rent', description: 'Bad', amount: '10', taxAmount: '20' })).status).toBe(400);

    const s = (await h.as(fin, A).get('/finance/summary')).body;
    const payments = await h.prisma.payment.findMany({ where: { companyId: A } });
    const paid = payments.reduce((t, p) => t + Number(p.amount), 0);
    expect(Number(s.income)).toBeCloseTo(paid, 2);
    expect(s.expenses).toBe('2000.00'); // unpaid bill is a payable, not an expense yet
    expect(s.payables.unpaidExpenses).toBe('500.50');
    expect(Number(s.netCashFlow)).toBeCloseTo(paid - 2000, 2);
    expect(s.receivables.aging.days31to60).toBe('1000.00');
    expect(Number(s.receivables.overdue)).toBeGreaterThanOrEqual(1000);
    expect(s.expensesByCategory[0]).toEqual({ category: 'Rent', amount: '2000.00' });
    expect(s.monthly.length).toBeGreaterThan(0);
    expect((await h.as(fin, A).get('/finance/summary?from=2020-01-01&to=2026-12-31')).status).toBe(400);
  });

  it('manages expenses and exports them', async () => {
    const e = await h.as(fin, A).post('/expenses').send({ category: 'Travel', description: 'Cab', amount: '120' });
    await h.as(fin, A).patch(`/expenses/${e.body.id}`).send({ status: 'UNPAID' }).expect(200);
    await h.as(fin, A).delete(`/expenses/${e.body.id}`).expect(204);
    expect((await h.as(fin, A).delete(`/expenses/${e.body.id}`)).status).toBe(404);
    const csv = await h.as(fin, A).get('/expenses/export');
    expect(csv.text).toContain('Office rent');
    expect(csv.text).not.toContain('Cab');
    expect((await h.as(exec, A).get('/expenses/export')).status).toBe(403);
  });

  it('writes audit entries for financial actions', async () => {
    const logs = await h.as(admin, A).get('/audit-logs?pageSize=200');
    const actions = logs.body.items.map((l: { action: string; entity: string }) => `${l.entity}:${l.action}`);
    expect(actions).toEqual(expect.arrayContaining(['invoice:issue', 'invoice:payment', 'invoice:void', 'purchase_order:receive', 'product:adjust_stock']));
  });
});
