import { describe, expect, it } from 'vitest';
import { emptyLine, linesToPayload, previewTotals, validateLines } from './DocumentForm';

const line = (over: Partial<ReturnType<typeof emptyLine>> = {}) => ({ ...emptyLine(), description: 'Item', unitPrice: '100.00', ...over });

describe('document line helpers', () => {
  it('previews totals with discount and GST', () => {
    const t = previewTotals([line({ quantity: '3', discountPct: '10', taxRate: '18' })]);
    expect(t).toEqual({ subtotal: 300, discount: 30, tax: 48.6, total: 318.6 });
  });

  it('rounds each line to paise like the server', () => {
    expect(previewTotals([line({ quantity: '1', unitPrice: '0.05', taxRate: '10' })]).tax).toBe(0.01);
  });

  it('validates before submitting', () => {
    expect(validateLines([])).toMatch(/at least one/i);
    expect(validateLines([line({ description: ' ' })])).toMatch(/description/i);
    expect(validateLines([line({ quantity: '0' })])).toMatch(/quantity/i);
    expect(validateLines([line({ unitPrice: '1.234' })])).toMatch(/unit price/i);
    expect(validateLines([line({ discountPct: '101' })])).toMatch(/discount/i);
    expect(validateLines([line({ taxRate: 'abc' })])).toMatch(/GST/);
    expect(validateLines([line()])).toBeNull();
  });

  it('omits empty optional fields from the API payload', () => {
    expect(linesToPayload([line()])[0]).toEqual({ description: 'Item', quantity: '1', unitPrice: '100.00', discountPct: '0', taxRate: '0' });
  });
});
