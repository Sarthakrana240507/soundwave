import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useGenres } from '@/api/hooks';
import type { AdminAlbum, AdminArtist } from '@/api/types';
import { Button, Field, toast } from '@/components/ui';
import { get, http, toApiError } from '@/lib/api';
import { useDebounced } from './data';
import { fmtTime } from '@/lib/format';

const LICENSES = ['CC0-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0', 'Public domain', 'Owned by the artist'];
const ACCEPT = '.mp3,.wav,.ogg,.flac,.m4a,audio/*';
const MAX_MB = 30;

/** Read the real duration in the browser: the API stores what the uploader says, so we don't make people type it. */
function readDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const a = new Audio();
    a.preload = 'metadata';
    a.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      if (Number.isFinite(a.duration) && a.duration > 0) resolve(Math.round(a.duration));
      else reject(new Error('unreadable'));
    };
    a.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
    a.src = url;
  });
}

function ArtistPicker({ value, onPick }: { value: AdminArtist | null; onPick: (a: AdminArtist | null) => void }) {
  const [term, setTerm] = useState('');
  const q = useDebounced(term.trim());
  const res = useQuery({ queryKey: ['pick-artist', q], enabled: q.length > 0, queryFn: async () => (await get<AdminArtist[]>('/admin/artists', { q, limit: 8, status: 'approved' })).data });
  if (value) return <div className="flex items-center justify-between rounded-xl border border-line bg-surface2 px-3.5 py-2.5"><span><span className="text-xs text-muted">Artist</span><br /><b>{value.name}</b></span><button type="button" className="text-sm text-brand" onClick={() => onPick(null)}>Change</button></div>;
  return (
    <div className="space-y-1.5"><label className="text-sm font-medium">Artist</label>
      <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search artists" aria-label="Search artists" className="w-full rounded-xl border border-line bg-surface2 px-3.5 py-2.5" />
      <ul className="max-h-40 overflow-auto">{(res.data ?? []).map((a) => <li key={a.id}><button type="button" onClick={() => onPick(a)} className="w-full rounded-lg px-3 py-2 text-left hover:bg-surface2">{a.name}</button></li>)}{q && res.data?.length === 0 && <li className="px-3 py-2 text-sm text-muted">No approved artists match.</li>}</ul>
    </div>
  );
}

export function UploadForm({ mode, onDone }: { mode: 'admin' | 'artist'; onDone?: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [duration, setDuration] = useState(0);
  const [title, setTitle] = useState('');
  const [license, setLicense] = useState(LICENSES[0]!);
  const [artist, setArtist] = useState<AdminArtist | null>(null);
  const [albumId, setAlbumId] = useState('');
  const [track, setTrack] = useState('');
  const [genres, setGenres] = useState<string[]>([]);
  const [explicit, setExplicit] = useState(false);
  const [premium, setPremium] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const drop = useRef<HTMLLabelElement>(null);
  const allGenres = useGenres();
  const artistId = mode === 'admin' ? artist?.id : undefined;
  const albums = useQuery({
    queryKey: ['upload-albums', mode, artistId],
    enabled: mode === 'artist' || !!artistId,
    queryFn: async () => (mode === 'artist' ? (await get<AdminAlbum[]>('/artist-dashboard/albums')).data : (await get<AdminAlbum[]>('/admin/albums', { artistId, limit: 50 })).data),
  });
  useEffect(() => setAlbumId(''), [artistId]);

  const choose = async (f: File | undefined) => {
    setError(null); setDuration(0);
    if (!f) return setFile(null);
    if (f.size > MAX_MB * 1024 * 1024) { setFile(null); return setError(`That file is ${(f.size / 1048576).toFixed(1)} MB. The limit is ${MAX_MB} MB.`); }
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
    try { setDuration(await readDuration(f)); } catch { setError("Couldn't read this audio file. Is it a valid mp3, wav, ogg, flac or m4a?"); setFile(null); }
  };

  const ready = !!file && duration > 0 && title.trim() && license && (mode === 'artist' || artist);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || !file) return;
    setError(null); setProgress(0);
    const fd = new FormData();
    fd.append('title', title.trim()); fd.append('durationSec', String(duration)); fd.append('license', license);
    if (artistId) fd.append('artistId', artistId);
    if (albumId) fd.append('albumId', albumId);
    if (track) fd.append('trackNumber', track);
    if (genres.length) fd.append('genreIds', genres.join(','));
    fd.append('explicit', String(explicit));
    if (mode === 'admin') fd.append('premiumOnly', String(premium));
    fd.append('audio', file); // file last so the server has the fields when the stream starts
    try {
      await http.post(mode === 'admin' ? '/admin/songs' : '/songs', fd, { timeout: 5 * 60_000, onUploadProgress: (p) => setProgress(p.total ? Math.round((p.loaded / p.total) * 100) : null) });
      toast.ok(mode === 'admin' ? 'Uploaded and published.' : 'Uploaded. It will go live after review.');
      setFile(null); setTitle(''); setTrack(''); setDuration(0); setProgress(null); onDone?.();
    } catch (err) { setError(toApiError(err).message); setProgress(null); }
  };
  const toggleGenre = (id: string) => setGenres((g) => (g.includes(id) ? g.filter((x) => x !== id) : g.length < 5 ? [...g, id] : g));
  return (
    <form onSubmit={(e) => void submit(e)} className="max-w-2xl space-y-5">
      <label ref={drop} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void choose(e.dataTransfer.files[0]); }} className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line px-6 py-10 text-center hover:border-brand focus-within:border-brand">
        <input type="file" accept={ACCEPT} className="sr-only" aria-label="Audio file" onChange={(e) => void choose(e.target.files?.[0])} />
        {file ? <><b>{file.name}</b><span className="text-sm text-muted">{(file.size / 1048576).toFixed(1)} MB{duration ? ` · ${fmtTime(duration)}` : ' · reading…'}</span></> : <><b>Drop an audio file or click to choose</b><span className="text-sm text-muted">mp3, wav, ogg, flac or m4a · up to {MAX_MB} MB. The file type is verified on the server.</span></>}
      </label>
      <Field label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
      {mode === 'admin' && <ArtistPicker value={artist} onPick={setArtist} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5"><label htmlFor="album" className="text-sm font-medium">Album (optional)</label>
          <select id="album" value={albumId} onChange={(e) => setAlbumId(e.target.value)} disabled={mode === 'admin' && !artist} className="w-full rounded-xl border border-line bg-surface2 px-3.5 py-2.5"><option value="">Single / no album</option>{(albums.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.title}{a.status !== 'approved' ? ` (${a.status})` : ''}</option>)}</select></div>
        <Field label="Track number" type="number" min={1} max={999} value={track} onChange={(e) => setTrack(e.target.value)} disabled={!albumId} />
      </div>
      <div className="space-y-1.5"><label htmlFor="license" className="text-sm font-medium">License</label>
        <select id="license" value={license} onChange={(e) => setLicense(e.target.value)} className="w-full rounded-xl border border-line bg-surface2 px-3.5 py-2.5">{LICENSES.map((l) => <option key={l}>{l}</option>)}</select>
        <p className="text-sm text-muted">Only upload audio you own or have the right to distribute.</p></div>
      <fieldset className="space-y-2"><legend className="text-sm font-medium">Genres <span className="text-muted">(up to 5)</span></legend>
        <div className="flex flex-wrap gap-2">{(allGenres.data ?? []).map((g) => <label key={g.id} className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-sm ${genres.includes(g.id) ? 'brand-gradient border-transparent text-onbrand' : 'border-line bg-surface'}`}><input type="checkbox" className="sr-only" checked={genres.includes(g.id)} onChange={() => toggleGenre(g.id)} />{g.name}</label>)}</div></fieldset>
      <div className="flex flex-wrap gap-6 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={explicit} onChange={(e) => setExplicit(e.target.checked)} className="size-4 accent-[var(--brand)]" />Explicit lyrics</label>
        {mode === 'admin' && <label className="flex items-center gap-2"><input type="checkbox" checked={premium} onChange={(e) => setPremium(e.target.checked)} className="size-4 accent-[var(--brand)]" />Premium only</label>}
      </div>
      {mode === 'artist' && <p className="rounded-xl bg-surface2 px-4 py-3 text-sm text-muted">New releases are reviewed before they appear in the catalogue. You can follow the status in <b>My songs</b>.</p>}
      {error && <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      {progress !== null && <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="Upload progress" className="h-2 overflow-hidden rounded-full bg-surface2"><div className="brand-gradient h-full transition-all" style={{ width: `${progress}%` }} /></div>}
      <Button type="submit" loading={progress !== null} disabled={!ready}>{progress !== null ? `Uploading ${progress}%` : mode === 'admin' ? 'Upload and publish' : 'Submit for review'}</Button>
    </form>
  );
}
