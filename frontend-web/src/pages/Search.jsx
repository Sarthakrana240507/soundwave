import React, { useState, useEffect } from 'react';
import SongCard from '../components/SongCard';
import { Search as SearchIcon } from 'lucide-react';
import { searchSongs } from '../services/api';

const Search = () => {
    const [keyword, setKeyword] = useState('');
    const [results, setResults] = useState([]);
    const [loading, setLoading] = useState(false);
    const [fallbackMessage, setFallbackMessage] = useState('');

    useEffect(() => {
        const delayDebounceFn = setTimeout(async () => {
            if (keyword) {
                setLoading(true);
                setFallbackMessage('');
                try {
                    const { data } = await searchSongs(keyword);
                    setResults(data);
                    if (data.length > 0 && !data.some((song) => {
                        const term = keyword.toLowerCase();
                        return [song.title, song.artist, song.album, song.genre]
                            .filter(Boolean)
                            .some((value) => String(value).toLowerCase().includes(term));
                    })) {
                        setFallbackMessage(`No exact "${keyword}" matches yet, so showing popular songs instead.`);
                    }
                } catch (err) {
                    console.error(err);
                    setFallbackMessage('Search failed. Make sure the backend is running on port 5001.');
                } finally {
                    setLoading(false);
                }
            } else {
                setResults([]);
                setFallbackMessage('');
            }
        }, 500);

        return () => clearTimeout(delayDebounceFn);
    }, [keyword]);

    return (
        <div className="fade-in">
            <div className="mb-10 relative max-w-2xl">
                <SearchIcon className="absolute left-6 top-1/2 -translate-y-1/2 text-gray-400" size={24} />
                <input
                    type="text"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder="What do you want to listen to?"
                    className="w-full h-16 bg-white/5 border border-white/10 rounded-2xl pl-16 pr-6 text-xl focus:border-primary focus:outline-none transition-all placeholder:text-gray-600"
                />
            </div>

            <section>
                <h3 className="text-2xl font-bold mb-6">{keyword ? `Results for "${keyword}"` : 'Genres'}</h3>
                {fallbackMessage && (
                    <div className="mb-6 rounded-2xl border border-primary/20 bg-primary/10 px-5 py-3 text-sm text-primary">
                        {fallbackMessage}
                    </div>
                )}

                {loading ? (
                    <div className="flex justify-center py-20">
                        <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
                    </div>
                ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6">
                        {results.map((song, i) => (
                            <SongCard key={song._id} song={song} i={i} songs={results} />
                        ))}
                    </div>
                )}

                {!keyword && !loading && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                        {['Rock', 'Pop', 'Jazz', 'Hip Hop', 'Classical', 'Electronic', 'Acoustic', 'Chill'].map(genre => (
                            <div
                                key={genre}
                                className="aspect-video glass-card rounded-2xl flex items-center justify-center cursor-pointer group overflow-hidden relative"
                                onClick={() => setKeyword(genre)}
                            >
                                <div className="absolute inset-0 bg-gradient-to-br from-primary/20 to-transparent group-hover:opacity-100 transition-opacity opacity-50"></div>
                                <span className="font-bold text-lg relative z-10">{genre}</span>
                            </div>
                        ))}
                    </div>
                )}
            </section>
        </div>
    );
};

export default Search;
