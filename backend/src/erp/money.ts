import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export const Dec = Prisma.Decimal;
export type Dec = Prisma.Decimal;

export const MONEY_RE = /^\d{1,12}(\.\d{1,2})?$/;
export const QTY_RE = /^\d{1,11}(\.\d{1,3})?$/;
export const PCT_RE = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;

/** Round half up to paise. All money maths uses Decimal; never JS numbers. */
export const round2 = (v: Dec) => v.toDecimalPlaces(2, 4);

export interface LineInput {
  description: string;
  quantity: string;
  unitPrice: string;
  discountPct?: string;
  taxRate?: string;
  productId?: string | null;
  hsnCode?: string | null;
}

export interface ComputedLine {
  productId: string | null;
  position: number;
  description: string;
  hsnCode: string | null;
  quantity: Dec;
  unitPrice: Dec;
  discountPct: Dec;
  taxRate: Dec;
  taxable: Dec;
  taxAmount: Dec;
  total: Dec;
  gross: Dec;
  discount: Dec;
}

export function computeLines(lines: LineInput[]) {
  const computed: ComputedLine[] = lines.map((l, position) => {
    const quantity = new Dec(l.quantity);
    const unitPrice = new Dec(l.unitPrice);
    const discountPct = new Dec(l.discountPct ?? '0');
    const taxRate = new Dec(l.taxRate ?? '0');
    if (quantity.lte(0)) throw new BadRequestException(`Line ${position + 1}: quantity must be greater than zero`);
    const gross = round2(quantity.mul(unitPrice));
    const discount = round2(gross.mul(discountPct).div(100));
    const taxable = gross.minus(discount);
    const taxAmount = round2(taxable.mul(taxRate).div(100));
    return {
      productId: l.productId ?? null, position, description: l.description, hsnCode: l.hsnCode ?? null,
      quantity, unitPrice, discountPct, taxRate, gross, discount, taxable, taxAmount, total: taxable.plus(taxAmount),
    };
  });
  const sum = (f: (l: ComputedLine) => Dec) => computed.reduce((t, l) => t.plus(f(l)), new Dec(0));
  return {
    lines: computed,
    subtotal: sum((l) => l.gross),
    discountTotal: sum((l) => l.discount),
    taxTotal: sum((l) => l.taxAmount),
    total: sum((l) => l.total),
  };
}

export const lineData = (l: ComputedLine) => ({
  productId: l.productId, position: l.position, description: l.description, hsnCode: l.hsnCode,
  quantity: l.quantity, unitPrice: l.unitPrice, discountPct: l.discountPct, taxRate: l.taxRate,
  taxable: l.taxable, taxAmount: l.taxAmount, total: l.total,
});

/** State code from the explicit field, else the first two digits of a GSTIN. */
export function stateOf(stateCode?: string | null, gstin?: string | null): string | null {
  if (stateCode && /^\d{2}$/.test(stateCode)) return stateCode;
  if (gstin && /^\d{2}/.test(gstin)) return gstin.slice(0, 2);
  return null;
}

/** Tax type is only decided when both states are configured; otherwise it stays UNSPECIFIED. */
export function gstTypeFor(company: { stateCode?: string | null; gstin?: string | null }, customer: { stateCode?: string | null; gstin?: string | null }) {
  const a = stateOf(company.stateCode, company.gstin);
  const b = stateOf(customer.stateCode, customer.gstin);
  if (!a || !b) return 'UNSPECIFIED' as const;
  return a === b ? ('INTRA' as const) : ('INTER' as const);
}

export function gstSplit(taxTotal: Dec, gstType: 'UNSPECIFIED' | 'INTRA' | 'INTER') {
  if (gstType === 'INTRA') {
    const cgst = round2(taxTotal.div(2));
    return { cgst: cgst.toFixed(2), sgst: taxTotal.minus(cgst).toFixed(2), igst: '0.00' };
  }
  if (gstType === 'INTER') return { cgst: '0.00', sgst: '0.00', igst: taxTotal.toFixed(2) };
  return { cgst: null, sgst: null, igst: null };
}

export const fmt = (v: Dec | null | undefined) => (v ?? new Dec(0)).toFixed(2);
