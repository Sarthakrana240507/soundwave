import React from 'react';
import { Play, Pause, Heart, MoreVertical } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { likeSong } from '../services/api';
import { useAuth } from '../context/AuthContext';

const SongCard = ({ song, i, songs }) => {
    const { currentSong, isPlaying, playPause, setQueueAndPlay } = usePlayer();
    const { profile, refreshProfile } = useAuth();
    const isLiked = profile?.likedSongs?.some((liked) => (liked._id || liked) === song._id);

    const handlePlayPause = () => {
        if (currentSong?._id === song._id) {
            playPause();
        } else {
            setQueueAndPlay(songs, i, 'library');
        }
    };

    const handleLike = async (event) => {
        event.stopPropagation();
        await likeSong(song._id);
        await refreshProfile();
    };

    return (
        <div className="glass-card rounded-2xl p-4 group">
            <div className="relative aspect-square mb-4 overflow-hidden rounded-xl">
                <img
                    src={song.coverImage || 'https://via.placeholder.com/150'}
                    alt={song.title}
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
                />
                <div className={`absolute inset-0 bg-black/40 flex items-center justify-center transition-opacity duration-300 ${currentSong?._id === song._id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}>
                    <button
                        onClick={handlePlayPause}
                        className="w-12 h-12 bg-primary rounded-full flex items-center justify-center shadow-xl hover:scale-110 transition-transform text-black"
                    >
                        {isPlaying && currentSong?._id === song._id ? <Pause fill="black" size={24} /> : <Play fill="black" size={24} className="ml-1" />}
                    </button>
                </div>
            </div>

            <div className="flex justify-between items-start">
                <div className="flex-1 min-w-0 pr-2">
                    <h3 className="font-bold text-white truncate hover:underline cursor-pointer">{song.title}</h3>
                    <p className="text-sm text-gray-400 truncate hover:text-white cursor-pointer transition-colors">{song.artist}</p>
                </div>
                <div className="flex gap-2">
                    <button onClick={handleLike} aria-label={isLiked ? 'Unlike song' : 'Like song'}>
                        <Heart
                            size={18}
                            className={`${isLiked ? 'text-primary' : 'text-gray-500'} hover:text-primary transition-colors`}
                            fill={isLiked ? '#1DB954' : 'none'}
                        />
                    </button>
                    <MoreVertical size={18} className="text-gray-600" />
                </div>
            </div>
        </div>
    );
};

export default SongCard;
