import React, { useEffect, useState, useRef } from 'react';
import { Play, Pause, SkipBack, SkipForward, Repeat, Shuffle, Volume2, Maximize2, ListMusic, Heart } from 'lucide-react';
import WaveSurfer from 'wavesurfer.js';
import { usePlayer } from '../context/PlayerContext';
import { createDownload, getSongStreamUrl, trackEvent } from '../services/api';

const Player = () => {
    const { currentSong, isPlaying, playPause, nextSong, prevSong, shuffle, setShuffle, repeat, setRepeat } = usePlayer();
    const [volume, setVolume] = useState(0.7);
    const [duration, setDuration] = useState(0);
    const [currentTime, setCurrentTime] = useState(0);
    const waveformRef = useRef(null);
    const wavesurferRef = useRef(null);

    useEffect(() => {
        if (waveformRef.current && currentSong) {
            if (wavesurferRef.current) wavesurferRef.current.destroy();

            wavesurferRef.current = WaveSurfer.create({
                container: waveformRef.current,
                waveColor: '#4f4f4f',
                progressColor: '#1DB954',
                cursorColor: 'transparent',
                barWidth: 2,
                barRadius: 3,
                responsive: true,
                height: 40,
                barGap: 3
            });

            const streamUrl = currentSong._id || currentSong.id
                ? getSongStreamUrl(currentSong)
                : currentSong.audioUrl || currentSong.url;

            wavesurferRef.current.load(streamUrl).catch((error) => {
                if (error?.name !== 'AbortError') {
                    console.error('Player failed to load song:', error);
                }
            });

            wavesurferRef.current.on('ready', () => {
                if (isPlaying) wavesurferRef.current.play();
                wavesurferRef.current.setVolume(volume);
                setDuration(wavesurferRef.current.getDuration());
            });

            wavesurferRef.current.on('error', (error) => {
                if (error?.name !== 'AbortError') {
                    console.error('WaveSurfer error:', error);
                }
            });

            wavesurferRef.current.on('timeupdate', (time) => {
                setCurrentTime(time);
            });

            wavesurferRef.current.on('finish', () => {
                trackEvent({
                    event: 'song_complete',
                    song: currentSong._id,
                    duration: Math.round(wavesurferRef.current.getDuration() || 0),
                    platform: 'web',
                }).catch(() => {});
                if (repeat === 'one') {
                    wavesurferRef.current.play(0);
                    return;
                }
                nextSong();
            });
        }

        return () => {
            if (wavesurferRef.current) wavesurferRef.current.destroy();
        };
    }, [currentSong]);

    useEffect(() => {
        if (wavesurferRef.current) {
            isPlaying ? wavesurferRef.current.play() : wavesurferRef.current.pause();
        }
    }, [isPlaying]);

    if (!currentSong) return null;

    const formatTime = (seconds) => {
        if (!Number.isFinite(seconds)) return '0:00';
        const minutes = Math.floor(seconds / 60);
        const remainder = Math.floor(seconds % 60).toString().padStart(2, '0');
        return `${minutes}:${remainder}`;
    };

    const handleDownload = async () => {
        await createDownload({
            songId: currentSong._id,
            deviceId: window.navigator.userAgent,
            deviceName: window.navigator.platform || 'Web browser',
            platform: 'web',
            localUri: currentSong.url,
        });
    };

    return (
        <div className="fixed bottom-0 left-0 right-0 h-24 glass flex items-center justify-between px-4 md:px-8 border-t border-white/5 z-50">
            {/* Song Info */}
            <div className="flex items-center gap-4 w-1/4 min-w-[200px]">
                <img src={currentSong.coverImage || 'https://via.placeholder.com/150'} alt={currentSong.title} className="w-14 h-14 rounded-lg object-cover shadow-lg border border-white/10" />
                <div className="flex-1 min-w-0">
                    <h4 className="font-bold text-white truncate text-sm md:text-base">{currentSong.title}</h4>
                    <p className="text-xs md:text-sm text-gray-400 truncate">{currentSong.artist}</p>
                </div>
                <Heart size={18} className="text-primary hidden sm:block" fill="#1DB954" />
            </div>

            {/* Controls & Waveform */}
            <div className="flex-1 flex flex-col items-center max-w-2xl px-4">
                <div className="flex items-center gap-6 mb-2">
                    <Shuffle
                        size={18}
                        className={`${shuffle ? 'text-primary' : 'text-gray-500'} hover:text-white cursor-pointer transition-colors`}
                        onClick={() => setShuffle(!shuffle)}
                    />
                    <SkipBack size={22} className="text-gray-300 hover:text-white cursor-pointer transition-colors" onClick={() => prevSong()} />
                    <button
                        onClick={() => playPause()}
                        className="w-10 h-10 bg-white rounded-full flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
                    >
                        {isPlaying ? <Pause fill="black" size={20} className="text-black" /> : <Play fill="black" size={20} className="text-black ml-1" />}
                    </button>
                    <SkipForward size={22} className="text-gray-300 hover:text-white cursor-pointer transition-colors" onClick={() => nextSong()} />
                    <Repeat
                        size={18}
                        className={`${repeat !== 'off' ? 'text-primary' : 'text-gray-500'} hover:text-white cursor-pointer transition-colors`}
                        onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')}
                    />
                </div>

                <div className="w-full flex items-center gap-3">
                    <span className="text-[10px] text-gray-400 w-8 text-right">{formatTime(currentTime)}</span>
                    <div ref={waveformRef} className="flex-1"></div>
                    <span className="text-[10px] text-gray-400 w-8">{formatTime(duration)}</span>
                </div>
            </div>

            {/* Volume & Extra */}
            <div className="w-1/4 hidden md:flex items-center justify-end gap-4">
                <ListMusic size={20} className="text-gray-400 hover:text-white cursor-pointer transition-colors" />
                <button onClick={handleDownload} className="text-xs text-gray-400 hover:text-white transition-colors">
                    Download
                </button>
                <div className="flex items-center gap-2 group w-32">
                    <Volume2 size={20} className="text-gray-400 group-hover:text-white transition-colors" />
                    <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={volume}
                        onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            setVolume(val);
                            if (wavesurferRef.current) wavesurferRef.current.setVolume(val);
                        }}
                        className="w-full h-1 bg-white/10 rounded-lg appearance-none cursor-pointer accent-primary"
                    />
                </div>
                <Maximize2 size={18} className="text-gray-400 hover:text-white cursor-pointer transition-colors" />
            </div>
        </div>
    );
};

export default Player;
