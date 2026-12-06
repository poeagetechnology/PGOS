export const inr = (v: string | number | null | undefined) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(v ?? 0));

export const dateFmt = (v: string | Date | null | undefined) =>
  v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const dateTimeFmt = (v: string | Date | null | undefined) =>
  v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

export const SOURCES = ['website', 'justdial', 'indiamart', 'facebook', 'instagram', 'linkedin', 'whatsapp', 'youtube', 'email', 'referral', 'webhook', 'manual', 'import'];
export const INDUSTRIES = ['Hospitals', 'Manufacturing', 'Education', 'Construction', 'Retail', 'Distributors', 'Healthcare', 'Real estate', 'IT companies'];
export const CITIES = ['Erode', 'Coimbatore', 'Salem', 'Chennai', 'Tiruppur', 'Madurai'];

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Drop empty strings so optional API fields are omitted instead of failing validation. */
export function clean<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null)) as Partial<T>;
}
