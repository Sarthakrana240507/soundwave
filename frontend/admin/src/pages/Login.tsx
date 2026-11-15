import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { authProvider, AuthProviderError } from '@/auth/provider';
import { session } from '@/auth/session';
import { Icon } from '@/components/icons';
import { Button, Field } from '@/components/ui';
import { toApiError } from '@/lib/api';

const schema = z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(1, 'Enter your password') });
export default function Login() {
  const nav = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const available = authProvider().available();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      const user = await session.login(v.email, v.password, false);
      if (user.role !== 'admin' && user.role !== 'artist') { await session.logout(); return setError('This account is not an admin or artist account.'); }
      nav('/', { replace: true });
    } catch (e) { setError(e instanceof AuthProviderError ? e.message : toApiError(e).message); }
  });
  return (
    <main className="grid min-h-full place-items-center px-4 py-10">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex items-center justify-center gap-2 text-2xl font-black"><span className="brand-gradient grid size-10 place-items-center rounded-2xl text-onbrand"><Icon name="music" /></span>SoundWave Studio</div>
        <form onSubmit={submit} noValidate className="space-y-4 rounded-3xl border border-line bg-surface p-6 shadow-2xl">
          <h1 className="text-xl font-bold">Sign in</h1>
          {!available && <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">Sign-in isn't configured for this build (missing Firebase settings).</p>}
          <Field label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
          <Field label="Password" type="password" autoComplete="current-password" error={errors.password?.message} {...register('password')} />
          {error && <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
          <Button type="submit" className="w-full" loading={isSubmitting} disabled={!available}>Sign in</Button>
        </form>
      </div>
    </main>
  );
}
