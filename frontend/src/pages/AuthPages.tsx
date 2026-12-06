import { zodResolver } from '@hookform/resolvers/zod';
import { Network } from 'lucide-react';
import { ReactNode, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { Button, ErrorBox, Field, Input } from '../components/ui';
import { publicApi } from '../lib/api';
import { useAuth } from '../lib/auth';

function Shell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="grid min-h-full lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-navy-950 p-12 text-white lg:flex">
        <div className="flex items-center gap-2 text-xl font-semibold">
          <Network className="h-7 w-7 text-blue-400" /> POEAGE GROUPS
        </div>
        <div>
          <h2 className="text-4xl leading-tight font-semibold">One platform for leads, customers and sales across every Poeage company.</h2>
          <p className="mt-4 max-w-md text-slate-300">Website and social enquiries land here automatically, get scored and assigned, and move through your pipeline.</p>
        </div>
        <p className="text-sm text-slate-400">Secure, role-based access with a full audit trail.</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-6">
          <div>
            <h1 className="text-2xl font-semibold">{title}</h1>
            <p className="text-sm text-slate-500">{subtitle}</p>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

const loginSchema = z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(1, 'Password is required') });

export function LoginPage() {
  const auth = useAuth();
  const nav = useNavigate();
  const [error, setError] = useState<unknown>(null);
  const { register, handleSubmit, formState } = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema) });
  if (auth.status === 'authed') return <Navigate to="/" replace />;

  return (
    <Shell title="Sign in" subtitle="Use your Poeage Groups account">
      <form
        className="space-y-4"
        onSubmit={handleSubmit(async (v) => {
          setError(null);
          try {
            await auth.signIn(v.email, v.password);
            nav('/', { replace: true });
          } catch (e) {
            setError(e);
          }
        })}
      >
        <ErrorBox error={error} />
        <Field label="Email" error={formState.errors.email?.message}>
          <Input type="email" autoComplete="username" {...register('email')} />
        </Field>
        <Field label="Password" error={formState.errors.password?.message}>
          <Input type="password" autoComplete="current-password" {...register('password')} />
        </Field>
        <Button type="submit" className="w-full" loading={formState.isSubmitting}>Sign in</Button>
        <p className="text-center text-sm">
          <Link to="/forgot-password" className="text-blue-600 hover:underline">Forgot password?</Link>
        </p>
      </form>
    </Shell>
  );
}

export function ForgotPasswordPage() {
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const { register, handleSubmit, formState } = useForm<{ email: string }>({ resolver: zodResolver(z.object({ email: z.string().email('Enter a valid email') })) });
  return (
    <Shell title="Reset your password" subtitle="Enter your account email">
      {done ? (
        <p role="status" className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">If the account exists, reset instructions have been issued. Contact your administrator if you do not receive them.</p>
      ) : (
        <form
          className="space-y-4"
          onSubmit={handleSubmit(async (v) => {
            try {
              await publicApi.post('/auth/forgot-password', v);
              setDone(true);
            } catch (e) {
              setError(e);
            }
          })}
        >
          <ErrorBox error={error} />
          <Field label="Email" error={formState.errors.email?.message}>
            <Input type="email" {...register('email')} />
          </Field>
          <Button type="submit" className="w-full" loading={formState.isSubmitting}>Send reset instructions</Button>
        </form>
      )}
      <p className="text-center text-sm"><Link to="/login" className="text-blue-600 hover:underline">Back to sign in</Link></p>
    </Shell>
  );
}

const resetSchema = z
  .object({
    newPassword: z.string().min(10, 'At least 10 characters').regex(/[a-z]/, 'Add a lower case letter').regex(/[A-Z]/, 'Add an upper case letter').regex(/\d/, 'Add a number'),
    confirm: z.string(),
  })
  .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [error, setError] = useState<unknown>(null);
  const { register, handleSubmit, formState } = useForm<z.infer<typeof resetSchema>>({ resolver: zodResolver(resetSchema) });
  return (
    <Shell title="Choose a new password" subtitle="Your reset link is valid for 30 minutes">
      <form
        className="space-y-4"
        onSubmit={handleSubmit(async (v) => {
          try {
            await publicApi.post('/auth/reset-password', { token: params.get('token') ?? '', newPassword: v.newPassword });
            nav('/login');
          } catch (e) {
            setError(e);
          }
        })}
      >
        <ErrorBox error={error} />
        <Field label="New password" error={formState.errors.newPassword?.message}>
          <Input type="password" autoComplete="new-password" {...register('newPassword')} />
        </Field>
        <Field label="Confirm password" error={formState.errors.confirm?.message}>
          <Input type="password" autoComplete="new-password" {...register('confirm')} />
        </Field>
        <Button type="submit" className="w-full" loading={formState.isSubmitting}>Update password</Button>
      </form>
    </Shell>
  );
}
