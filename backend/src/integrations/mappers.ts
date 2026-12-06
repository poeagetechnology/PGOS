export type Provider = 'JUSTDIAL' | 'INDIAMART' | 'WEBHOOK';

export interface LeadData {
  name: string;
  email?: string;
  phone?: string;
  businessName?: string;
  industry?: string;
  city?: string;
  message?: string;
  sourceDetail?: string;
}

export interface MappedRecord {
  externalId?: string;
  data?: LeadData;
  error?: string;
}

type Raw = Record<string, unknown>;

const cut = (v: string | undefined, n: number) => (v ? v.slice(0, n) : undefined);

/** Case-insensitive string lookup that ignores empty values, objects and "null"/"NA" placeholders. */
function pick(raw: Raw, ...keys: string[]): string | undefined {
  const lower = new Map(Object.keys(raw).map((k) => [k.toLowerCase().replace(/[\s_-]/g, ''), k]));
  for (const key of keys) {
    const real = lower.get(key.toLowerCase().replace(/[\s_-]/g, ''));
    if (!real) continue;
    const v = raw[real];
    if (typeof v !== 'string' && typeof v !== 'number') continue;
    const s = String(v).trim();
    if (s && !['null', 'na', 'n/a', 'undefined'].includes(s.toLowerCase())) return s;
  }
  return undefined;
}

const validEmail = (e?: string) => (e && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e.toLowerCase() : undefined);

function finish(externalId: string | undefined, data: Partial<LeadData>, fallbackName: string): MappedRecord {
  const phone = cut(data.phone, 30);
  const email = validEmail(data.email);
  if (!phone && !email) return { externalId, error: 'The lead has no phone number or email address' };
  return {
    externalId: cut(externalId, 100),
    data: {
      name: cut(data.name, 120) && data.name!.length >= 2 ? data.name!.slice(0, 120) : fallbackName,
      phone, email,
      businessName: cut(data.businessName, 160), industry: cut(data.industry, 80), city: cut(data.city, 80),
      message: cut(data.message, 2000), sourceDetail: cut(data.sourceDetail, 200),
    },
  };
}

/**
 * JustDial "lead push" fields: leadid, leadtype, prefix, name, mobile, phone, email, date, time,
 * category, city, area, brancharea, dncmobile, dncphone, company, pincode, branchpin, parentid.
 */
function justdial(raw: Raw): MappedRecord {
  const name = [pick(raw, 'prefix'), pick(raw, 'name')].filter(Boolean).join(' ');
  const leadId = pick(raw, 'leadid');
  const area = [pick(raw, 'area'), pick(raw, 'brancharea'), pick(raw, 'pincode')].filter(Boolean).join(', ');
  const lines = [
    'Enquiry received via JustDial.',
    pick(raw, 'category') && `Category: ${pick(raw, 'category')}`,
    pick(raw, 'leadtype') && `Lead type: ${pick(raw, 'leadtype')}`,
    area && `Area: ${area}`,
    (pick(raw, 'date') || pick(raw, 'time')) && `Enquiry time: ${[pick(raw, 'date'), pick(raw, 'time')].filter(Boolean).join(' ')}`,
    (pick(raw, 'dncmobile') === '1' || pick(raw, 'dncphone') === '1') && 'Number is on the DND registry: do not use it for promotions.',
  ].filter(Boolean);
  return finish(leadId, {
    name, phone: pick(raw, 'mobile') ?? pick(raw, 'phone'), email: pick(raw, 'email'), city: pick(raw, 'city'),
    businessName: pick(raw, 'company'), industry: pick(raw, 'category'), message: lines.join('\n'),
    sourceDetail: leadId ? `leadid:${leadId}` : undefined,
  }, `JustDial lead ${leadId ?? ''}`.trim());
}

/** IndiaMART push/pull fields: UNIQUE_QUERY_ID, SENDER_*, QUERY_PRODUCT_NAME, QUERY_MESSAGE, QUERY_TYPE. */
function indiamart(raw: Raw): MappedRecord {
  const id = pick(raw, 'UNIQUE_QUERY_ID');
  const lines = [
    'Enquiry received via IndiaMART.',
    pick(raw, 'QUERY_PRODUCT_NAME') && `Product: ${pick(raw, 'QUERY_PRODUCT_NAME')}`,
    pick(raw, 'QUERY_MESSAGE') && `Message: ${pick(raw, 'QUERY_MESSAGE')}`,
    pick(raw, 'QUERY_TYPE') && `Query type: ${pick(raw, 'QUERY_TYPE')}`,
    pick(raw, 'SENDER_STATE') && `State: ${pick(raw, 'SENDER_STATE')}`,
  ].filter(Boolean);
  return finish(id, {
    name: pick(raw, 'SENDER_NAME'), phone: pick(raw, 'SENDER_MOBILE') ?? pick(raw, 'SENDER_MOBILE_ALT'), email: pick(raw, 'SENDER_EMAIL') ?? pick(raw, 'SENDER_EMAIL_ALT'),
    businessName: pick(raw, 'SENDER_COMPANY'), city: pick(raw, 'SENDER_CITY'), industry: pick(raw, 'QUERY_PRODUCT_NAME'),
    message: lines.join('\n'), sourceDetail: id ? `query:${id}` : undefined,
  }, `IndiaMART lead ${id ?? ''}`.trim());
}

/** Any other source (website builders, Zapier, Make, Google Forms, Meta lead ads relays) using common field names. */
function generic(raw: Raw): MappedRecord {
  const id = pick(raw, 'id', 'lead_id', 'leadid', 'external_id', 'externalid');
  return finish(id, {
    name: pick(raw, 'name', 'full_name', 'fullname', 'customer_name', 'contact_name'),
    phone: pick(raw, 'phone', 'mobile', 'phone_number', 'phonenumber', 'whatsapp', 'contact'),
    email: pick(raw, 'email', 'email_address', 'emailaddress'),
    businessName: pick(raw, 'company', 'company_name', 'business', 'businessname', 'organisation', 'organization'),
    city: pick(raw, 'city', 'location'),
    industry: pick(raw, 'category', 'industry', 'product', 'service'),
    message: pick(raw, 'message', 'notes', 'comment', 'comments', 'requirement', 'description'),
    sourceDetail: id ? `id:${id}` : undefined,
  }, 'Web lead');
}

const MAPPERS: Record<Provider, (raw: Raw) => MappedRecord> = { JUSTDIAL: justdial, INDIAMART: indiamart, WEBHOOK: generic };

/** Accepts one object, an array, or a wrapper such as { RESPONSE: [...] } / { leads: [...] } / { data: [...] }. */
export function extractRecords(raw: unknown): Raw[] {
  const asList = (v: unknown): Raw[] | null => {
    if (Array.isArray(v)) return v.filter((x): x is Raw => !!x && typeof x === 'object' && !Array.isArray(x));
    if (v && typeof v === 'object') return [v as Raw];
    return null;
  };
  if (Array.isArray(raw)) return asList(raw) ?? [];
  if (raw && typeof raw === 'object') {
    const obj = raw as Raw;
    for (const key of ['RESPONSE', 'response', 'leads', 'data']) {
      if (obj[key] && typeof obj[key] === 'object') {
        const inner = asList(obj[key]);
        if (inner && inner.length) return inner;
      }
    }
    return [obj];
  }
  return [];
}

export const mapRecord = (provider: Provider, raw: Raw): MappedRecord => MAPPERS[provider](raw);

export const SOURCE_TAG: Record<Provider, string> = { JUSTDIAL: 'justdial', INDIAMART: 'indiamart', WEBHOOK: 'webhook' };

export function samplePayload(provider: Provider): Raw {
  const phone = `9${Math.floor(100_000_000 + Math.random() * 899_999_999)}`;
  const stamp = Date.now();
  if (provider === 'JUSTDIAL') {
    return { leadid: `TEST-${stamp}`, leadtype: 'Enquiry', prefix: 'Mr.', name: '[TEST] JustDial Lead', mobile: phone, email: 'test.justdial@example.com', city: 'Erode', area: 'Perundurai Road', category: 'Software Companies', company: 'Test Traders', date: new Date().toISOString().slice(0, 10), time: new Date().toISOString().slice(11, 19) };
  }
  if (provider === 'INDIAMART') {
    return { RESPONSE: { UNIQUE_QUERY_ID: `TEST-${stamp}`, QUERY_TYPE: 'W', SENDER_NAME: '[TEST] IndiaMART Lead', SENDER_MOBILE: phone, SENDER_EMAIL: 'test.indiamart@example.com', SENDER_COMPANY: 'Test Exports', SENDER_CITY: 'Coimbatore', QUERY_PRODUCT_NAME: 'ERP software', QUERY_MESSAGE: 'Please share a quotation' } };
  }
  return { id: `TEST-${stamp}`, name: '[TEST] Webhook Lead', phone, email: 'test.webhook@example.com', city: 'Salem', message: 'Test enquiry sent from the integration screen' };
}
