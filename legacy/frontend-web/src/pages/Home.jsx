import React, { useEffect, useState } from 'react';
import SongCard from '../components/SongCard';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import { getAlbums, getArtists, getRecommendations, getSongs } from '../services/api';

const Home = () => {
    const { currentUser } = useAuth();
    const [songs, setSongs] = useState([]);
    const [recommendations, setRecommendations] = useState([]);
    const [artists, setArtists] = useState([]);
    const [albums, setAlbums] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        const fetchMusic = async () => {
            setLoading(true);
            setError('');
            try {
                const [songsRes, recsRes, artistsRes, albumsRes] = await Promise.all([
                    getSongs().catch(() => ({ data: [] })),
                    getRecommendations().catch(() => ({ data: [] })),
                    getArtists().catch(() => ({ data: [] })),
                    getAlbums().catch(() => ({ data: [] })),
                ]);
                setSongs(songsRes.data || []);
                setRecommendations(recsRes.data || []);
                setArtists(artistsRes.data || []);
                setAlbums(albumsRes.data || []);
            } catch (err) {
                console.error(err);
                setError('Backend is not reachable. Start it with: cd backend && npm start');
            } finally {
                setLoading(false);
            }
        };

        if (currentUser) {
            fetchMusic();
        }
    }, [currentUser]);

    const container = {
        hidden: { opacity: 0 },
        show: {
            opacity: 1,
            transition: { staggerChildren: 0.1 }
        }
    };

    const item = {
        hidden: { y: 20, opacity: 0 },
        show: { y: 0, opacity: 1 }
    };

    return (
        <div className="fade-in">
            <header className="mb-10">
                <h2 className="text-4xl font-bold mb-2">Welcome Back, {currentUser?.displayName || 'User'}</h2>
                <p className="text-gray-400">Personalized from your listening history and liked songs.</p>
            </header>

            {loading ? (
                <div className="text-primary text-center my-10">Loading your music...</div>
            ) : (
                <>
                    {error && (
                        <div className="mb-8 rounded-2xl border border-red-500/30 bg-red-500/10 px-5 py-4 text-red-300">
                            {error}
                        </div>
                    )}

                    {/* Recommendations */}
                    {recommendations.length > 0 && (
                        <section className="mb-12">
                            <div className="flex justify-between items-end mb-6">
                                <h3 className="text-2xl font-bold">Made for You</h3>
                                <button className="text-primary font-semibold hover:underline">Show all</button>
                            </div>
                            <motion.div
                                variants={container}
                                initial="hidden"
                                animate="show"
                                className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6"
                            >
                                {recommendations.slice(0, 5).map((song, i) => (
                                    <motion.div key={song._id} variants={item}>
                                        <SongCard song={song} i={i} songs={recommendations} />
                                    </motion.div>
                                ))}
                            </motion.div>
                        </section>
                    )}

                    {/* Trending */}
                    <section>
                        <div className="flex justify-between items-end mb-6">
                            <h3 className="text-2xl font-bold">Trending Now</h3>
                            <button className="text-primary font-semibold hover:underline">Show all</button>
                        </div>
                        {songs.length > 0 ? (
                            <motion.div
                                variants={container}
                                initial="hidden"
                                animate="show"
                                className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6"
                            >
                                {songs.slice(0, 10).map((song, i) => (
                                    <motion.div key={song._id} variants={item}>
                                        <SongCard song={song} i={i} songs={songs} />
                                    </motion.div>
                                ))}
                            </motion.div>
                        ) : (
                            <div className="glass-card rounded-2xl p-6 text-gray-500">
                                No songs found yet. Run <span className="text-primary font-semibold">npm run seed</span> from the project root, then refresh this page.
                            </div>
                        )}
                    </section>

                    {songs.length > 0 && (
                        <section className="mt-12">
                            <div className="flex justify-between items-end mb-6">
                                <h3 className="text-2xl font-bold">New Releases</h3>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6">
                                {[...songs]
                                    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
                                    .slice(0, 5)
                                    .map((song, i, list) => (
                                        <SongCard key={song._id} song={song} i={i} songs={list} />
                                    ))}
                            </div>
                        </section>
                    )}

                    {artists.length > 0 && (
                        <section className="mt-12">
                            <h3 className="text-2xl font-bold mb-6">Popular Artists</h3>
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-5">
                                {artists.slice(0, 6).map((artist) => (
                                    <div key={artist._id} className="glass-card rounded-2xl p-4 text-center">
                                        <img src={artist.image} alt={artist.name} className="w-full aspect-square object-cover rounded-full mb-4" />
                                        <h4 className="font-bold truncate">{artist.name}</h4>
                                        <p className="text-sm text-gray-500">{artist.followers || 0} followers</p>
                                    </div>
                                ))}
                            </div>
                        </section>
                    )}

                    {albums.length > 0 && (
                        <section className="mt-12">
                            <h3 className="text-2xl font-bold mb-6">Albums</h3>
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6">
                                {albums.slice(0, 5).map((album) => (
                                    <div key={album._id} className="glass-card rounded-2xl p-4">
                                        <img src={album.coverImage} alt={album.title} className="w-full aspect-square object-cover rounded-xl mb-4" />
                                        <h4 className="font-bold truncate">{album.title}</h4>
                                        <p className="text-sm text-gray-400 truncate">{album.artist}</p>
                                    </div>
                                ))}
                            </div>
                        </section>
                    )}
                </>
            )}
        </div>
    );
};

export default Home;
