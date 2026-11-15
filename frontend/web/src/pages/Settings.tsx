import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { qk } from '@/api/hooks';
import type { NotificationPrefs, Session, User } from '@/api/types';
import { ListSkeleton } from '@/components/cards';
import { Button, ErrorState, Field, Modal, Section, toast } from '@/components/ui';
import { session } from '@/auth/session';
import { useAuth } from '@/auth/store';
import { get, send, toApiError } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { resetPlayback } from '@/player/engine';

const schema = z.object({
  displayName: z.string().trim().min(1, 'Enter a name').max(60),
  username: z.string().regex(/^$|^[a-z0-9_]{3,30}$/, '3–30 lowercase letters, digits or _'),
  bio: z.string().max(300),
});

function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl bg-surface px-4 py-3">
      <span><span className="block font-medium">{label}</span>{hint && <span className="block text-sm text-muted">{hint}</span>}</span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="size-5 accent-[var(--brand)]" />
    </label>
  );
}

function ProfileForm({ user }: { user: User }) {
  const setUser = useAuth((s) => s.setUser);
  const { register, handleSubmit, formState: { errors, isSubmitting, isDirty } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { displayName: user.displayName, username: user.username ?? '', bio: user.bio ?? '' } });
  const submit = handleSubmit(async (v) => {
    try {
      const patch: Record<string, string> = { displayName: v.displayName, bio: v.bio };
      if (v.username) patch.username = v.username;
      setUser((await send<User>('patch', '/users/me', patch)).data);
      toast.ok('Profile saved');
    } catch (e) { toast.error(toApiError(e).message); }
  });
  return (
    <form onSubmit={submit} className="max-w-md space-y-4" noValidate>
      <Field label="Display name" error={errors.displayName?.message} {...register('displayName')} />
      <Field label="Username" hint="Optional. Lowercase letters, digits and underscores." error={errors.username?.message} {...register('username')} />
      <Field label="Bio" error={errors.bio?.message} {...register('bio')} />
      <Button type="submit" loading={isSubmitting} disabled={!isDirty}>Save changes</Button>
    </form>
  );
}

function Prefs({ user }: { user: User }) {
  const setUser = useAuth((s) => s.setUser);
  const save = useMutation({
    mutationFn: (body: object) => send<User>('patch', '/users/me', body),
    onSuccess: (r) => setUser(r.data),
    onError: (e) => toast.error(toApiError(e).message),
  });
  const savePrefs = useMutation({
    mutationFn: (body: Partial<NotificationPrefs>) => send<NotificationPrefs>('patch', '/notifications/preferences', body),
    onSuccess: (r) => setUser({ ...user, notificationPrefs: r.data }),
    onError: (e) => toast.error(toApiError(e).message),
  });
  const np = user.notificationPrefs;
  const pref = (k: keyof NotificationPrefs, label: string, hint?: string) => <Toggle key={k} label={label} hint={hint} checked={np[k]} disabled={savePrefs.isPending} onChange={(v) => savePrefs.mutate({ [k]: v })} />;
  return (
    <div className="max-w-xl space-y-6">
      <Section title="Privacy">
        <div className="space-y-2">
          <Toggle label="Hide my listening activity" hint="Friends won't see what you play or like." checked={user.privacy.hideListeningActivity} onChange={(v) => save.mutate({ privacy: { hideListeningActivity: v } })} />
          <Toggle label="Private profile" hint="Only followers see your playlists and activity." checked={user.privacy.privateProfile} onChange={(v) => save.mutate({ privacy: { privateProfile: v } })} />
        </div>
      </Section>
      <Section title="Notifications">
        <div className="space-y-2">
          {pref('push', 'Push notifications')}{pref('email', 'Email notifications', 'Security alerts and invitations')}
          {pref('newRelease', 'New releases', 'From artists you follow')}{pref('follower', 'New followers')}{pref('collaboration', 'Collaboration invites')}{pref('recommendation', 'Recommendations')}
        </div>
        <p className="text-xs text-muted">Security alerts are always delivered.</p>
      </Section>
    </div>
  );
}

function Sessions() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: qk.sessions, queryFn: async () => (await get<Session[]>('/auth/sessions')).data });
  const revoke = useMutation({ mutationFn: (id: string) => send('delete', `/auth/sessions/${id}`), onSuccess: () => { void qc.invalidateQueries({ queryKey: qk.sessions }); toast.ok('Session signed out'); }, onError: (e) => toast.error(toApiError(e).message) });
  if (q.isLoading) return <ListSkeleton n={2} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <ul className="max-w-xl space-y-2">
      {q.data!.map((s) => (
        <li key={s.id} className="flex items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3">
          <div className="min-w-0"><p className="truncate font-medium">{s.userAgent?.slice(0, 50) ?? 'Unknown device'}{s.current && <span className="ml-2 rounded-full brand-gradient px-2 py-0.5 text-[10px] font-bold text-onbrand">This device</span>}</p><p className="text-sm text-muted">Active {timeAgo(s.lastUsedAt)}{s.ip ? ` · ${s.ip}` : ''}</p></div>
          {!s.current && <Button variant="secondary" size="sm" loading={revoke.isPending && revoke.variables === s.id} onClick={() => revoke.mutate(s.id)}>Sign out</Button>}
        </li>
      ))}
    </ul>
  );
}

function Danger() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const nav = useNavigate();
  const qc = useQueryClient();
  const del = useMutation({
    mutationFn: () => send('delete', '/users/me'),
    onSuccess: async () => { resetPlayback(); await session.logout(); qc.clear(); nav('/login', { replace: true }); },
    onError: (e) => toast.error(toApiError(e).message),
  });
  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>Delete my account</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Delete your account?">
        <p className="mb-3 text-sm text-muted">This permanently removes your sign-in and personal details and signs you out everywhere. Playlists you shared are kept anonymously. This can't be undone.</p>
        <Field label="Type DELETE to confirm" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
        <div className="mt-4 flex justify-end gap-2"><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button variant="danger" disabled={text !== 'DELETE'} loading={del.isPending} onClick={() => del.mutate()}>Delete account</Button></div>
      </Modal>
    </>
  );
}

export default function Settings() {
  const user = useAuth((s) => s.user)!;
  return (
    <div className="mx-auto max-w-screen-md space-y-10 pt-2">
      <h1 className="text-3xl font-black tracking-tight">Settings</h1>
      <Section title="Profile"><ProfileForm user={user} /></Section>
      <Prefs user={user} />
      <Section title="Where you're signed in"><Sessions /></Section>
      <Section title="Danger zone"><Danger /></Section>
    </div>
  );
}
