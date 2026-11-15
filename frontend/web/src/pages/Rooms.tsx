import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ListSkeleton } from '@/components/cards';
import { Button, EmptyState, Field, QueryBoundary, Section, toast } from '@/components/ui';
import { useAuth } from '@/auth/store';
import { get, send, toApiError } from '@/lib/api';

export default function Rooms() {
  const nav = useNavigate();
  const user = useAuth((s) => s.user)!;
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const mine = useQuery({ queryKey: ['rooms', 'mine'], queryFn: async () => (await get<{ code: string; name: string; isHost: boolean }[]>('/rooms')).data });
  const create = useMutation({ mutationFn: async () => (await send<{ code: string }>('post', '/rooms', { name: name.trim() })).data, onSuccess: (r) => nav(`/rooms/${r.code}`), onError: (e) => toast.error(toApiError(e).message) });
  const canHost = user.plan !== 'free';
  const cleaned = code.trim().toUpperCase();
  return (
    <div className="mx-auto max-w-screen-md space-y-8 pt-2">
      <header><h1 className="text-3xl font-black tracking-tight">Listening Rooms</h1><p className="text-muted">Listen in sync with friends. The host controls playback; everyone can add songs.</p></header>
      <Section title="Join a room">
        <form className="flex max-w-sm gap-2" onSubmit={(e) => { e.preventDefault(); if (/^[A-Z2-9]{6}$/.test(cleaned)) nav(`/rooms/${cleaned}`); else toast.error('Room codes are 6 letters/numbers.'); }}>
          <input value={code} onChange={(e) => setCode(e.target.value)} maxLength={6} placeholder="ABC234" aria-label="Room code" className="min-w-0 flex-1 rounded-xl border border-line bg-surface2 px-3 py-2.5 font-mono uppercase tracking-widest" />
          <Button type="submit" disabled={cleaned.length !== 6}>Join</Button>
        </form>
      </Section>
      <Section title="Host a room">
        {canHost ? (
          <form className="flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate(); }}>
            <div className="flex-1"><Field label="Room name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Friday night jam" /></div>
            <Button type="submit" className="self-end" loading={create.isPending} disabled={!name.trim()}>Create</Button>
          </form>
        ) : <EmptyState title="Hosting is a Premium feature" body="Anyone can join a room with a code. Upgrade to host your own." action={<Link to="/premium"><Button>See plans</Button></Link>} />}
      </Section>
      <Section title="Your active rooms">
        <QueryBoundary q={mine} skeleton={<ListSkeleton n={2} />} isEmpty={(d) => d.length === 0} empty={<EmptyState title="No active rooms" body="Rooms you're in show up here." />}>
          {(d) => <ul className="space-y-2">{d.map((r) => <li key={r.code}><Link to={`/rooms/${r.code}`} className="flex items-center justify-between rounded-xl bg-surface px-4 py-3 hover:bg-surface2"><span className="font-semibold">{r.name}{r.isHost && <span className="ml-2 text-xs text-brand">host</span>}</span><span className="font-mono text-sm text-muted">{r.code}</span></Link></li>)}</ul>}
        </QueryBoundary>
      </Section>
    </div>
  );
}
