import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useParams, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { Button, ErrorBox, Field, Input, Select, Spinner, Textarea } from '../components/ui';
import { publicApi } from '../lib/api';
import { trackEvent } from '../lib/firebase';
import { CITIES, INDUSTRIES, clean } from '../lib/utils';

const schema = z
  .object({
    name: z.string().min(2, 'Please enter your name'),
    email: z.union([z.literal(''), z.string().email('Enter a valid email')]),
    phone: z.string().max(30),
    businessName: z.string().max(160),
    industry: z.string(),
    city: z.string(),
    message: z.string().max(2000),
    consent: z.boolean().refine((v) => v, 'Please agree so we can contact you'),
    hp: z.string(),
  })
  .refine((v) => v.email || v.phone, { path: ['phone'], message: 'Provide a phone number or an email' });

type Values = z.infer<typeof schema>;

/**
 * Public enquiry form. Social profile links and website buttons point here as
 * /enquiry/<company key>?source=instagram so every lead is attributed to its channel.
 */
export function PublicEnquiryPage() {
  const { key = '' } = useParams();
  const [params] = useSearchParams();
  const rawSource = (params.get('source') ?? 'website').toLowerCase();
  const source = /^[a-z0-9_-]{1,40}$/.test(rawSource) ? rawSource : 'website';
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const company = useQuery({ queryKey: ['enquiry', key], queryFn: () => publicApi.get<{ name: string; brandColor: string }>(`/public/enquiries/${key}`), retry: false });
  const { register, handleSubmit, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', email: '', phone: '', businessName: '', industry: '', city: '', message: '', consent: false, hp: '' },
  });

  if (company.isLoading) return <Spinner />;
  if (company.error || !company.data) return <p className="p-10 text-center text-slate-600">This enquiry link is not valid.</p>;

  return (
    <div className="mx-auto max-w-xl p-6">
      <div className="mb-6 border-l-4 pl-4" style={{ borderColor: company.data.brandColor }}>
        <h1 className="text-2xl font-semibold">{company.data.name}</h1>
        <p className="text-slate-500">Tell us what you need and our team will get back to you.</p>
      </div>
      {sent ? (
        <div role="status" className="flex items-start gap-3 rounded-xl bg-emerald-50 p-5 text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-5 w-5" />
          <div>
            <p className="font-medium">Thank you — your enquiry has been received.</p>
            <p className="text-sm">A member of our team will contact you shortly.</p>
          </div>
        </div>
      ) : (
        <form
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
          onSubmit={handleSubmit(async (v) => {
            setError(null);
            try {
              const ref = document.referrer ? new URL(document.referrer).hostname : '';
              await publicApi.post(`/public/enquiries/${key}`, clean({ ...v, source, sourceDetail: ref }));
              setSent(true);
              trackEvent('enquiry_submitted', { source });
            } catch (e) {
              setError(e);
            }
          })}
        >
          <ErrorBox error={error} />
          <Field label="Your name *" error={formState.errors.name?.message}><Input {...register('name')} autoComplete="name" /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone" error={formState.errors.phone?.message}><Input type="tel" {...register('phone')} autoComplete="tel" /></Field>
            <Field label="Email" error={formState.errors.email?.message}><Input type="email" {...register('email')} autoComplete="email" /></Field>
          </div>
          <Field label="Business name"><Input {...register('businessName')} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Industry">
              <Select {...register('industry')}>
                <option value="">Select…</option>
                {INDUSTRIES.map((i) => <option key={i}>{i}</option>)}
              </Select>
            </Field>
            <Field label="City">
              <Input list="cities" {...register('city')} />
              <datalist id="cities">{CITIES.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
          </div>
          <Field label="How can we help?"><Textarea {...register('message')} /></Field>
          <div className="absolute -left-[9999px]" aria-hidden="true">
            <input tabIndex={-1} autoComplete="off" {...register('hp')} />
          </div>
          <label className="flex items-start gap-2 text-sm text-slate-600">
            <input type="checkbox" className="mt-1" {...register('consent')} />
            <span>I agree that {company.data.name} may contact me about this enquiry.</span>
          </label>
          {formState.errors.consent && <p role="alert" className="text-xs text-red-600">{formState.errors.consent.message}</p>}
          <Button type="submit" className="w-full" loading={formState.isSubmitting}>Send enquiry</Button>
        </form>
      )}
    </div>
  );
}
