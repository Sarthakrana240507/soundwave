import React, { useEffect, useState } from 'react';
import SongCard from '../components/SongCard';
import { Download, Heart, History, ListMusic, Plus, Trash2 } from 'lucide-react';
import {
    createPlaylist,
    deleteDownload,
    deletePlaylist,
    getDownloads,
    getHistory,
    getMyPlaylists,
    getProfile,
} from '../services/api';

const Library = () => {
    const [activeTab, setActiveTab] = useState('liked');
    const [profile, setProfile] = useState(null);
    const [history, setHistory] = useState([]);
    const [playlists, setPlaylists] = useState([]);
    const [downloads, setDownloads] = useState([]);
    const [loading, setLoading] = useState(false);
    const [playlistName, setPlaylistName] = useState('');

    const loadData = async () => {
        setLoading(true);
        try {
            const [profileRes, historyRes, playlistsRes, downloadsRes] = await Promise.all([
                getProfile(),
                getHistory(),
                getMyPlaylists(),
                getDownloads(),
            ]);
            setProfile(profileRes.data);
            setHistory(historyRes.data);
            setPlaylists(playlistsRes.data);
            setDownloads(downloadsRes.data);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadData();
    }, []);

    const handleCreatePlaylist = async (event) => {
        event.preventDefault();
        if (!playlistName.trim()) return;
        await createPlaylist({ name: playlistName.trim(), description: 'Created from SoundWave web' });
        setPlaylistName('');
        await loadData();
    };

    const songs = activeTab === 'liked'
        ? profile?.likedSongs || []
        : activeTab === 'recent'
            ? history.map(item => item.song).filter(Boolean)
            : [];

    return (
        <div className="fade-in">
            <header className="mb-10">
                <h2 className="text-4xl font-bold mb-6">Your Library</h2>
                <div className="flex flex-wrap gap-3">
                    <TabButton active={activeTab === 'liked'} onClick={() => setActiveTab('liked')} icon={<Heart size={18} />} label="Liked" />
                    <TabButton active={activeTab === 'recent'} onClick={() => setActiveTab('recent')} icon={<History size={18} />} label="History" />
                    <TabButton active={activeTab === 'playlists'} onClick={() => setActiveTab('playlists')} icon={<ListMusic size={18} />} label="Playlists" />
                    <TabButton active={activeTab === 'downloads'} onClick={() => setActiveTab('downloads')} icon={<Download size={18} />} label="Downloads" />
                </div>
            </header>

            {loading ? (
                <div className="flex justify-center py-20">
                    <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
                </div>
            ) : activeTab === 'playlists' ? (
                <section className="space-y-6">
                    <form onSubmit={handleCreatePlaylist} className="flex flex-col sm:flex-row gap-3 max-w-xl">
                        <input
                            value={playlistName}
                            onChange={(event) => setPlaylistName(event.target.value)}
                            placeholder="Playlist name"
                            className="flex-1 h-12 bg-white/5 border border-white/10 rounded-xl px-4 focus:border-primary focus:outline-none"
                        />
                        <button className="h-12 px-5 bg-primary text-black font-bold rounded-xl flex items-center justify-center gap-2">
                            <Plus size={18} /> Create
                        </button>
                    </form>

                    <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
                        {playlists.map((playlist) => (
                            <div key={playlist._id} className="glass-card rounded-2xl p-5">
                                <div className="flex items-center gap-4">
                                    <img src={playlist.coverImage} alt={playlist.name} className="w-16 h-16 rounded-xl object-cover" />
                                    <div className="flex-1 min-w-0">
                                        <h3 className="font-bold truncate">{playlist.name}</h3>
                                        <p className="text-sm text-gray-400">{playlist.songs?.length || 0} songs</p>
                                    </div>
                                    <button onClick={async () => { await deletePlaylist(playlist._id); await loadData(); }} className="text-gray-500 hover:text-red-400">
                                        <Trash2 size={18} />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                </section>
            ) : activeTab === 'downloads' ? (
                <section className="space-y-3">
                    {downloads.map((download) => (
                        <div key={download._id} className="glass-card rounded-2xl p-4 flex items-center gap-4">
                            <img src={download.song?.coverImage} alt={download.song?.title} className="w-14 h-14 rounded-lg object-cover" />
                            <div className="flex-1 min-w-0">
                                <h3 className="font-bold truncate">{download.song?.title}</h3>
                                <p className="text-sm text-gray-400 truncate">{download.deviceName} - {download.status}</p>
                            </div>
                            <button onClick={async () => { await deleteDownload(download._id); await loadData(); }} className="text-gray-500 hover:text-red-400">
                                <Trash2 size={18} />
                            </button>
                        </div>
                    ))}
                </section>
            ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6">
                    {songs.length > 0 ? songs.map((song, i) => (
                        <SongCard key={`${song._id}-${i}`} song={song} i={i} songs={songs} />
                    )) : (
                        <div className="col-span-full py-20 text-center text-gray-500 border-2 border-dashed border-white/5 rounded-2xl">
                            <p className="text-xl font-medium mb-2">No items found</p>
                            <p>Start listening to build your library</p>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

const TabButton = ({ active, onClick, icon, label }) => (
    <button
        onClick={onClick}
        className={`flex items-center gap-2 px-5 py-3 rounded-xl font-semibold transition-all ${active ? 'bg-white text-black' : 'bg-white/5 text-gray-400 hover:bg-white/10 hover:text-white'}`}
    >
        {icon} {label}
    </button>
);

export default Library;
