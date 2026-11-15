import React, { useEffect, useState } from 'react';
import { Save, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { updateProfile } from '../services/api';

const Profile = () => {
    const { profile, refreshProfile } = useAuth();
    const [name, setName] = useState(profile?.name || '');
    const [avatar, setAvatar] = useState(profile?.avatar || '');
    const [favoriteGenres, setFavoriteGenres] = useState((profile?.favoriteGenres || []).join(', '));
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        setName(profile?.name || '');
        setAvatar(profile?.avatar || '');
        setFavoriteGenres((profile?.favoriteGenres || []).join(', '));
    }, [profile]);

    const handleSubmit = async (event) => {
        event.preventDefault();
        setSaving(true);
        await updateProfile({
            name,
            avatar,
            favoriteGenres: favoriteGenres.split(',').map(item => item.trim()).filter(Boolean),
        });
        await refreshProfile();
        setSaving(false);
    };

    return (
        <div className="fade-in max-w-3xl">
            <header className="mb-10">
                <h2 className="text-4xl font-bold mb-2">Profile</h2>
                <p className="text-gray-400">Listening time: {Math.round((profile?.totalListeningSeconds || 0) / 60)} minutes</p>
            </header>

            <form onSubmit={handleSubmit} className="glass-card rounded-2xl p-6 space-y-5">
                <div className="flex items-center gap-5">
                    <img
                        src={avatar || profile?.avatar || 'https://placehold.co/300x300/111827/ffffff?text=SW'}
                        alt={name || 'Profile'}
                        className="w-24 h-24 rounded-2xl object-cover"
                    />
                    <div>
                        <p className="font-bold">{profile?.email}</p>
                        <p className="text-sm text-gray-400">{profile?.isAdmin ? 'Administrator' : 'Listener'}</p>
                    </div>
                </div>

                <label className="block">
                    <span className="text-sm text-gray-400">Display name</span>
                    <div className="relative mt-2">
                        <User className="absolute left-4 top-3.5 text-gray-500" size={18} />
                        <input value={name} onChange={(event) => setName(event.target.value)} className="w-full h-12 bg-white/5 border border-white/10 rounded-xl pl-12 pr-4 focus:border-primary focus:outline-none" />
                    </div>
                </label>

                <label className="block">
                    <span className="text-sm text-gray-400">Profile image URL</span>
                    <input value={avatar} onChange={(event) => setAvatar(event.target.value)} className="mt-2 w-full h-12 bg-white/5 border border-white/10 rounded-xl px-4 focus:border-primary focus:outline-none" />
                </label>

                <label className="block">
                    <span className="text-sm text-gray-400">Favorite genres</span>
                    <input value={favoriteGenres} onChange={(event) => setFavoriteGenres(event.target.value)} className="mt-2 w-full h-12 bg-white/5 border border-white/10 rounded-xl px-4 focus:border-primary focus:outline-none" placeholder="Pop, Indie, Electronic" />
                </label>

                <button disabled={saving} className="h-12 px-5 bg-primary text-black font-bold rounded-xl flex items-center gap-2 disabled:opacity-60">
                    <Save size={18} /> {saving ? 'Saving...' : 'Save'}
                </button>
            </form>
        </div>
    );
};

export default Profile;
