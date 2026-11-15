import React, { useEffect, useState } from 'react';
import { BarChart3, Music, Send, Shield, Upload } from 'lucide-react';
import {
    adminCreateAlbum,
    adminCreateArtist,
    adminCreateSong,
    adminListUsers,
    createNotification,
    getAnalyticsDashboard,
} from '../services/api';
import { uploadMedia } from '../services/storage';

const emptySong = { title: '', artist: '', album: '', genre: '', duration: '', url: '', coverImage: '' };
const emptyArtist = { name: '', bio: '', image: '', genres: '' };
const emptyAlbum = { title: '', artist: '', coverImage: '', genre: '', releaseDate: '' };

const Admin = () => {
    const [dashboard, setDashboard] = useState(null);
    const [users, setUsers] = useState([]);
    const [song, setSong] = useState(emptySong);
    const [artist, setArtist] = useState(emptyArtist);
    const [album, setAlbum] = useState(emptyAlbum);
    const [notice, setNotice] = useState({ title: '', body: '', type: 'system' });
    const [songAudioFile, setSongAudioFile] = useState(null);
    const [songCoverFile, setSongCoverFile] = useState(null);
    const [artistImageFile, setArtistImageFile] = useState(null);
    const [albumCoverFile, setAlbumCoverFile] = useState(null);
    const [message, setMessage] = useState('');

    const loadAdminData = async () => {
        const [dashboardRes, usersRes] = await Promise.all([
            getAnalyticsDashboard(),
            adminListUsers(),
        ]);
        setDashboard(dashboardRes.data);
        setUsers(usersRes.data);
    };

    useEffect(() => {
        loadAdminData().catch(() => setMessage('Admin access is required.'));
    }, []);

    const saveSong = async (event) => {
        event.preventDefault();
        setMessage('Uploading song media...');
        const [audioUrl, coverUrl] = await Promise.all([
            songAudioFile ? uploadMedia(songAudioFile, 'songs') : Promise.resolve(song.url),
            songCoverFile ? uploadMedia(songCoverFile, 'covers') : Promise.resolve(song.coverImage),
        ]);
        await adminCreateSong({
            ...song,
            url: audioUrl,
            coverImage: coverUrl,
            duration: Number(song.duration || 0),
        });
        setSong(emptySong);
        setSongAudioFile(null);
        setSongCoverFile(null);
        setMessage('Song uploaded to catalog.');
        await loadAdminData();
    };

    const saveArtist = async (event) => {
        event.preventDefault();
        setMessage('Uploading artist image...');
        const image = artistImageFile ? await uploadMedia(artistImageFile, 'artists') : artist.image;
        await adminCreateArtist({ ...artist, image, genres: artist.genres.split(',').map(item => item.trim()).filter(Boolean) });
        setArtist(emptyArtist);
        setArtistImageFile(null);
        setMessage('Artist created.');
    };

    const saveAlbum = async (event) => {
        event.preventDefault();
        setMessage('Uploading album cover...');
        const coverImage = albumCoverFile ? await uploadMedia(albumCoverFile, 'albums') : album.coverImage;
        await adminCreateAlbum({ ...album, coverImage });
        setAlbum(emptyAlbum);
        setAlbumCoverFile(null);
        setMessage('Album created.');
    };

    const sendNotice = async (event) => {
        event.preventDefault();
        await createNotification(notice);
        setNotice({ title: '', body: '', type: 'system' });
        setMessage('Notification queued.');
    };

    return (
        <div className="fade-in space-y-10">
            <header>
                <h2 className="text-4xl font-bold mb-2">Admin</h2>
                <p className="text-gray-400">Catalog, notification, user, and analytics operations.</p>
            </header>

            {message && <div className="bg-primary/10 text-primary border border-primary/20 rounded-xl px-4 py-3">{message}</div>}

            <section className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <Metric icon={<Shield />} label="Users" value={dashboard?.totals?.users || 0} />
                <Metric icon={<Music />} label="Songs" value={dashboard?.totals?.songs || 0} />
                <Metric icon={<BarChart3 />} label="DAU" value={dashboard?.dailyActiveUsers || 0} />
                <Metric icon={<Upload />} label="Listening Hours" value={Math.round((dashboard?.listeningDurationSeconds || 0) / 3600)} />
            </section>

            <section className="grid xl:grid-cols-3 gap-6">
                <AdminForm title="Upload Song" onSubmit={saveSong}>
                    <Input value={song.title} onChange={(value) => setSong({ ...song, title: value })} placeholder="Title" />
                    <Input value={song.artist} onChange={(value) => setSong({ ...song, artist: value })} placeholder="Artist" />
                    <Input value={song.album} onChange={(value) => setSong({ ...song, album: value })} placeholder="Album" />
                    <Input value={song.genre} onChange={(value) => setSong({ ...song, genre: value })} placeholder="Genre" />
                    <Input value={song.duration} onChange={(value) => setSong({ ...song, duration: value })} placeholder="Duration seconds" />
                    <Input value={song.url} onChange={(value) => setSong({ ...song, url: value })} placeholder="Firebase Storage audio URL" />
                    <Input value={song.coverImage} onChange={(value) => setSong({ ...song, coverImage: value })} placeholder="Cover image URL" />
                    <FileInput label="Audio file" accept="audio/*" onChange={setSongAudioFile} />
                    <FileInput label="Cover image" accept="image/*" onChange={setSongCoverFile} />
                </AdminForm>

                <AdminForm title="Create Artist" onSubmit={saveArtist}>
                    <Input value={artist.name} onChange={(value) => setArtist({ ...artist, name: value })} placeholder="Name" />
                    <Input value={artist.image} onChange={(value) => setArtist({ ...artist, image: value })} placeholder="Image URL" />
                    <Input value={artist.genres} onChange={(value) => setArtist({ ...artist, genres: value })} placeholder="Genres" />
                    <FileInput label="Artist image" accept="image/*" onChange={setArtistImageFile} />
                    <textarea value={artist.bio} onChange={(event) => setArtist({ ...artist, bio: event.target.value })} placeholder="Biography" className="min-h-24 bg-white/5 border border-white/10 rounded-xl px-4 py-3 focus:border-primary focus:outline-none" />
                </AdminForm>

                <AdminForm title="Create Album" onSubmit={saveAlbum}>
                    <Input value={album.title} onChange={(value) => setAlbum({ ...album, title: value })} placeholder="Title" />
                    <Input value={album.artist} onChange={(value) => setAlbum({ ...album, artist: value })} placeholder="Artist" />
                    <Input value={album.coverImage} onChange={(value) => setAlbum({ ...album, coverImage: value })} placeholder="Cover image URL" />
                    <Input value={album.genre} onChange={(value) => setAlbum({ ...album, genre: value })} placeholder="Genre" />
                    <Input value={album.releaseDate} onChange={(value) => setAlbum({ ...album, releaseDate: value })} placeholder="Release date" />
                    <FileInput label="Album cover" accept="image/*" onChange={setAlbumCoverFile} />
                </AdminForm>
            </section>

            <section className="grid xl:grid-cols-2 gap-6">
                <AdminForm title="Send Notification" onSubmit={sendNotice} buttonIcon={<Send size={18} />}>
                    <Input value={notice.title} onChange={(value) => setNotice({ ...notice, title: value })} placeholder="Title" />
                    <Input value={notice.body} onChange={(value) => setNotice({ ...notice, body: value })} placeholder="Body" />
                    <select value={notice.type} onChange={(event) => setNotice({ ...notice, type: event.target.value })} className="h-12 bg-white/5 border border-white/10 rounded-xl px-4 focus:border-primary focus:outline-none">
                        <option value="system">System</option>
                        <option value="new_song">New Song</option>
                        <option value="playlist_update">Playlist Update</option>
                        <option value="recommendation">Recommendation</option>
                    </select>
                </AdminForm>

                <div className="glass-card rounded-2xl p-5">
                    <h3 className="text-xl font-bold mb-4">Recent Users</h3>
                    <div className="space-y-3 max-h-96 overflow-auto">
                        {users.map((user) => (
                            <div key={user._id} className="flex items-center justify-between border-b border-white/5 pb-3">
                                <div>
                                    <p className="font-semibold">{user.name}</p>
                                    <p className="text-sm text-gray-500">{user.email}</p>
                                </div>
                                <span className="text-xs text-gray-400">{user.isAdmin ? 'Admin' : 'Listener'}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </section>
        </div>
    );
};

const Metric = ({ icon, label, value }) => (
    <div className="glass-card rounded-2xl p-5">
        <div className="text-primary mb-4">{icon}</div>
        <p className="text-3xl font-bold">{value}</p>
        <p className="text-sm text-gray-400">{label}</p>
    </div>
);

const AdminForm = ({ title, onSubmit, children, buttonIcon = <Upload size={18} /> }) => (
    <form onSubmit={onSubmit} className="glass-card rounded-2xl p-5 space-y-3">
        <h3 className="text-xl font-bold mb-4">{title}</h3>
        {children}
        <button className="h-12 px-5 bg-primary text-black font-bold rounded-xl flex items-center gap-2">
            {buttonIcon} Save
        </button>
    </form>
);

const Input = ({ value, onChange, placeholder }) => (
    <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="w-full h-12 bg-white/5 border border-white/10 rounded-xl px-4 focus:border-primary focus:outline-none" />
);

const FileInput = ({ label, accept, onChange }) => (
    <label className="block text-sm text-gray-400">
        {label}
        <input
            type="file"
            accept={accept}
            onChange={(event) => onChange(event.target.files?.[0] || null)}
            className="mt-2 block w-full text-sm text-gray-300 file:mr-4 file:rounded-lg file:border-0 file:bg-primary file:px-4 file:py-2 file:font-bold file:text-black"
        />
    </label>
);

export default Admin;
