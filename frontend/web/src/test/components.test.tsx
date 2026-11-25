import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song } from '@/api/types';
import { ApiError } from '@/lib/api';

vi.mock('@/auth/session', () => ({ session: { login: vi.fn(), google: vi.fn(), register: vi.fn(), logout: vi.fn() } }));
vi.mock('@/auth/provider', async (orig) => ({ ...(await orig<typeof import('@/auth/provider')>()), authProvider: () => ({ available: () => true }) }));
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return { ...real, get: vi.fn(async (url: string) => (url.includes('liked-songs') ? { success: true, data: [{ id: 'liked-1' }], meta: { nextCursor: null, limit: 50 } } : { success: true, data: [] })), send: vi.fn(async () => ({ success: true, data: {} })), http: { post: vi.fn() } };
});

import { session } from '@/auth/session';
import { useAuth } from '@/auth/store';
import { RequireAuth } from '@/components/guards';
import { SongRow } from '@/components/songs';
import { Login, Register } from '@/pages/auth';
import { usePlayer } from '@/player/store';
import { send } from '@/lib/api';

const wrap = (ui: React.ReactNode, path = '/') => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter></QueryClientProvider>);
};
const song: Song = { id: 'song-1', title: 'Pulse', artist: { id: 'a1', name: 'Aurora', imageUrl: null, verified: true }, album: { id: 'al1', title: 'Waves', coverUrl: null }, trackNumber: 1, genreIds: [], durationSec: 125, coverUrl: null, explicit: false, premiumOnly: true, license: 'CC0', playCount: 0, likeCount: 0, status: 'approved', releasedAt: '2025-01-01' };

beforeEach(() => { vi.clearAllMocks(); useAuth.setState({ user: null, accessToken: null, ready: true }); usePlayer.getState().clear(); });

describe('route guards', () => {
  const tree = <Routes><Route path="/login" element={<p>login page</p>} /><Route element={<RequireAuth />}><Route path="/" element={<p>private home</p>} /></Route></Routes>;
  it('redirects anonymous users to login', () => {
    wrap(tree);
    expect(screen.getByText('login page')).toBeInTheDocument();
  });
  it('waits for the silent refresh before deciding (no login flash on reload)', () => {
    useAuth.setState({ ready: false });
    const { container } = wrap(tree);
    expect(screen.queryByText('login page')).not.toBeInTheDocument();
    expect(container.querySelector('.skeleton')).toBeTruthy();
  });
  it('renders the page for signed-in users', () => {
    useAuth.setState({ user: { id: 'u' } as never });
    wrap(tree);
    expect(screen.getByText('private home')).toBeInTheDocument();
  });
});

describe('Login form', () => {
  it('validates before calling the API and announces errors', async () => {
    wrap(<Login />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    expect(session.login).not.toHaveBeenCalled();
  });

  it('submits credentials and the remember-me flag', async () => {
    vi.mocked(session.login).mockResolvedValue({} as never);
    wrap(<Login />);
    await userEvent.type(screen.getByLabelText('Email'), 'me@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'Secret123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(session.login).toHaveBeenCalledWith('me@example.com', 'Secret123', true));
  });

  it('shows a clear message and a resend option when the email is unverified', async () => {
    vi.mocked(session.login).mockRejectedValue(new ApiError(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email before signing in'));
    wrap(<Login />);
    await userEvent.type(screen.getByLabelText('Email'), 'me@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Please verify your email');
    expect(screen.getByRole('button', { name: /resend verification email/i })).toBeInTheDocument();
  });
});

describe('Register: the demo inbox notice', () => {
  const fill = async () => {
    await userEvent.type(screen.getByLabelText('Display name'), 'Demo Person');
    await userEvent.type(screen.getByLabelText('Email'), 'demo@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'Passw0rdXyz');
    await userEvent.type(screen.getByLabelText('Confirm password'), 'Passw0rdXyz');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  };
  const user = { id: 'u1', email: 'demo@example.com', displayName: 'Demo Person', role: 'user', plan: 'free' };

  it('says no real email is sent and links to the demo inbox when the server runs one', async () => {
    vi.mocked(session.register).mockResolvedValue({ user, verificationEmailSent: true, demoInboxUrl: 'http://localhost:4000/__demo/mail' } as never);
    wrap(<Register />);
    await fill();
    const note = await screen.findByRole('note');
    expect(note).toHaveTextContent(/no real email is sent/i);
    expect(within(note).getByRole('link', { name: /demo inbox/i })).toHaveAttribute('href', 'http://localhost:4000/__demo/mail');
  });

  it('shows no demo notice for real deployments', async () => {
    vi.mocked(session.register).mockResolvedValue({ user, verificationEmailSent: true } as never);
    wrap(<Register />);
    await fill();
    await screen.findByText(/We sent a verification link/);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });
});

describe('SongRow', () => {
  const row = () => wrap(<SongRow song={song} index={1} context={[song]} contextIndex={0} source="test" />);
  it('plays the song in its context when the play button is pressed', async () => {
    row();
    await userEvent.click(screen.getByRole('button', { name: /Play Pulse/ }));
    expect(usePlayer.getState()).toMatchObject({ playing: true, source: 'test' });
    expect(usePlayer.getState().queue[0]!.id).toBe('song-1');
  });
  it('shows duration, artist link, and a Premium badge', () => {
    row();
    expect(screen.getByText('2:05')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Aurora' })).toHaveAttribute('href', '/artist/a1');
    expect(screen.getByText('PREMIUM')).toBeInTheDocument();
  });
  it('likes a song through the API when the heart is pressed', async () => {
    row();
    await userEvent.click(await screen.findByRole('button', { name: 'Save to liked songs' }));
    await waitFor(() => expect(send).toHaveBeenCalledWith('post', '/library/likes', { targetType: 'song', targetId: 'song-1' }));
  });
  it('adds to queue from the menu', async () => {
    usePlayer.getState().playQueue([{ ...song, id: 'other', title: 'Other' }], 0);
    row();
    await userEvent.click(screen.getByRole('button', { name: /More options for Pulse/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Add to queue' }));
    expect(usePlayer.getState().queue.map((s) => s.id)).toEqual(['other', 'song-1']);
  });
});
