import { zodResolver } from '@hookform/resolvers/zod';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { authProvider, AuthProviderError } from '@/auth/provider';
import { session } from '@/auth/session';
import { http, toApiError } from '@/lib/api';
import { Button, Field } from '@/components/ui';
import { Icon } from '@/components/icons';

function Shell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="grid min-h-full place-items-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <Link to="/" className="flex items-center justify-center gap-2 text-2xl font-black"><span className="brand-gradient grid size-10 place-items-center rounded-2xl text-onbrand"><Icon name="music" /></span>SoundWave</Link>
        <div className="rounded-3xl border border-line bg-surface p-6 shadow-2xl sm:p-8">
          <h1 className="text-2xl font-bold">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
          <div className="mt-6 space-y-4">{children}</div>
        </div>
      </div>
    </main>
  );
}
const msgOf = (e: unknown) => (e instanceof AuthProviderError ? e.message : toApiError(e).message);
const FormError = ({ text }: { text?: string | null }) => (text ? <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{text}</p> : null);

/* ---------------- Login ---------------- */
const loginSchema = z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(1, 'Enter your password'), remember: z.boolean() });
export function Login() {
  const nav = useNavigate();
  const loc = useLocation();
  const from = (loc.state as { from?: string } | null)?.from ?? '/';
  const [error, setError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [sent, setSent] = useState(false);
  const available = authProvider().available();
  const { register, handleSubmit, getValues, formState: { errors, isSubmitting } } = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema), defaultValues: { remember: true } });

  const fail = (e: unknown) => {
    const err = toApiError(e);
    setUnverified(err.code === 'EMAIL_NOT_VERIFIED');
    setError(e instanceof AuthProviderError ? e.message : err.message);
  };
  const submit = handleSubmit(async (v) => {
    setError(null); setUnverified(false);
    try { await session.login(v.email, v.password, v.remember); nav(from, { replace: true }); } catch (e) { fail(e); }
  });
  const google = async () => {
    setError(null);
    try { await session.google(); nav(from, { replace: true }); } catch (e) { fail(e); }
  };
  const resend = async () => {
    try { await http.post('/auth/resend-verification', { email: getValues('email') }); setSent(true); } catch (e) { setError(msgOf(e)); }
  };
  return (
    <Shell title="Welcome back" subtitle="Sign in to keep listening.">
      {!available && <FormError text="Sign-in isn't configured for this build (missing Firebase settings)." />}
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
        <Field label="Password" type="password" autoComplete="current-password" error={errors.password?.message} {...register('password')} />
        <div className="flex items-center justify-between text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" {...register('remember')} className="size-4 accent-[var(--brand)]" />Remember me</label>
          <Link to="/forgot-password" className="text-brand hover:underline">Forgot password?</Link>
        </div>
        <FormError text={error} />
        {unverified && (
          <div className="rounded-xl border border-line bg-surface2 p-3 text-sm">
            {sent ? 'Verification email sent. Check your inbox.' : <>Your email isn't verified yet. <button type="button" onClick={() => void resend()} className="text-brand underline">Resend verification email</button></>}
            {' '}<Link to="/verify-email" className="text-brand underline">I've verified it</Link>
          </div>
        )}
        <Button type="submit" className="w-full" loading={isSubmitting} disabled={!available}>Sign in</Button>
      </form>
      <div className="flex items-center gap-3 text-xs text-muted"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
      <Button variant="secondary" className="w-full" onClick={() => void google()} disabled={!available}>Continue with Google</Button>
      <p className="text-center text-sm text-muted">New here? <Link to="/register" className="font-semibold text-brand hover:underline">Create an account</Link></p>
    </Shell>
  );
}

/* ---------------- Register ---------------- */
const pw = z.string().min(8, 'At least 8 characters').regex(/[a-z]/, 'Add a lowercase letter').regex(/[A-Z]/, 'Add an uppercase letter').regex(/\d/, 'Add a digit');
const regSchema = z.object({ displayName: z.string().trim().min(1, 'Enter a name').max(60), email: z.string().email('Enter a valid email'), password: pw, confirm: z.string() }).refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });
export function Register() {
  const [done, setDone] = useState<{ email: string; sent: boolean; demoInbox?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof regSchema>>({ resolver: zodResolver(regSchema) });
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      const r = await session.register({ email: v.email, password: v.password, displayName: v.displayName });
      setDone({ email: v.email, sent: r.verificationEmailSent, demoInbox: r.demoInboxUrl });
    } catch (e) { setError(msgOf(e)); }
  });
  if (done) {
    return (
      <Shell title="Check your email" subtitle={done.sent ? `We sent a verification link to ${done.email}.` : `Your account is created, but we couldn't send the email to ${done.email} right now.`}>
        {done.demoInbox && <p role="note" className="rounded-xl border-2 border-brand bg-surface px-3 py-2 text-sm font-semibold">Demo mode: no real email is sent. <a className="underline" href={done.demoInbox} target="_blank" rel="noreferrer">Open the demo inbox</a> to read it.</p>}
        <p className="text-sm text-muted">Open the link, then come back and sign in.</p>
        {resent && <p role="status" className="text-sm text-ok">Sent again.</p>}
        <FormError text={error} />
        <Button variant="secondary" className="w-full" onClick={() => void http.post('/auth/resend-verification', { email: done.email }).then(() => setResent(true)).catch((e) => setError(msgOf(e)))}>Resend email</Button>
        <Link to="/login" className="block text-center text-sm font-semibold text-brand hover:underline">Go to sign in</Link>
      </Shell>
    );
  }
  return (
    <Shell title="Create your account" subtitle="Free forever. Upgrade any time.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Display name" autoComplete="name" error={errors.displayName?.message} {...register('displayName')} />
        <Field label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
        <Field label="Password" type="password" autoComplete="new-password" hint="8+ characters with upper, lower case and a digit" error={errors.password?.message} {...register('password')} />
        <Field label="Confirm password" type="password" autoComplete="new-password" error={errors.confirm?.message} {...register('confirm')} />
        <FormError text={error} />
        <Button type="submit" className="w-full" loading={isSubmitting}>Create account</Button>
      </form>
      <p className="text-center text-sm text-muted">Already have an account? <Link to="/login" className="font-semibold text-brand hover:underline">Sign in</Link></p>
    </Shell>
  );
}

/* ---------------- Verify email ---------------- */
export function VerifyEmail() {
  const nav = useNavigate();
  const [state, setState] = useState<'idle' | 'checking' | 'pending' | 'nosession'>('idle');
  const [error, setError] = useState<string | null>(null);
  const check = async () => {
    setState('checking'); setError(null);
    try {
      const u = await session.confirmVerification();
      if (!u) return setState('nosession');
      nav('/login', { replace: true, state: { verified: true } });
    } catch (e) {
      const err = toApiError(e);
      if (err.code === 'EMAIL_NOT_VERIFIED') setState('pending'); else { setError(err.message); setState('idle'); }
    }
  };
  return (
    <Shell title="Verify your email" subtitle="Click the link we emailed you, then confirm below.">
      {state === 'pending' && <p role="status" className="text-sm text-muted">We can't see the verification yet. Open the link in your email first.</p>}
      {state === 'nosession' && <p role="status" className="text-sm text-muted">Sign in first, then we'll confirm your email.</p>}
      <FormError text={error} />
      <Button className="w-full" onClick={() => void check()} loading={state === 'checking'}>I've verified my email</Button>
      <Link to="/login" className="block text-center text-sm font-semibold text-brand hover:underline">Back to sign in</Link>
    </Shell>
  );
}

/* ---------------- Forgot / reset ---------------- */
export function ForgotPassword() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<{ email: string }>({ resolver: zodResolver(z.object({ email: z.string().email('Enter a valid email') })) });
  const submit = handleSubmit(async ({ email }) => {
    setError(null);
    try { await http.post('/auth/forgot-password', { email }); setSent(true); } catch (e) { setError(msgOf(e)); }
  });
  return (
    <Shell title="Reset your password" subtitle="We'll email you a link if the account exists.">
      {sent ? <p role="status" className="rounded-xl bg-surface2 p-3 text-sm">If that email has an account, a reset link is on its way.</p> : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
          <FormError text={error} />
          <Button type="submit" className="w-full" loading={isSubmitting}>Send reset link</Button>
        </form>
      )}
      <Link to="/login" className="block text-center text-sm font-semibold text-brand hover:underline">Back to sign in</Link>
    </Shell>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const oobCode = params.get('oobCode') ?? '';
  const nav = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const schema = z.object({ newPassword: pw, confirm: z.string() }).refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  const submit = handleSubmit(async (v) => {
    setError(null);
    try { await http.post('/auth/reset-password', { oobCode, newPassword: v.newPassword }); nav('/login', { replace: true, state: { reset: true } }); } catch (e) { setError(msgOf(e)); }
  });
  if (!oobCode) return <Shell title="Invalid link" subtitle="This reset link is missing its code."><Link to="/forgot-password" className="text-brand underline">Request a new link</Link></Shell>;
  return (
    <Shell title="Choose a new password">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="New password" type="password" autoComplete="new-password" error={errors.newPassword?.message} {...register('newPassword')} />
        <Field label="Confirm password" type="password" autoComplete="new-password" error={errors.confirm?.message} {...register('confirm')} />
        <FormError text={error} />
        <Button type="submit" className="w-full" loading={isSubmitting}>Update password</Button>
      </form>
    </Shell>
  );
}
