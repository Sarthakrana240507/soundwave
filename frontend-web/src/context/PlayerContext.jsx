import React, { createContext, useContext, useState } from 'react';
import { recordSongPlay, trackEvent } from '../services/api';

const PlayerContext = createContext();

export function usePlayer() {
    return useContext(PlayerContext);
}

export function PlayerProvider({ children }) {
    const [currentSong, setCurrentSong] = useState(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [queue, setQueue] = useState([]);
    const [currentIndex, setCurrentIndex] = useState(0);
    const [shuffle, setShuffle] = useState(false);
    const [repeat, setRepeat] = useState('off');

    const recordPlayback = (song, source = 'player') => {
        if (!song?._id) return;
        recordSongPlay(song._id, { source, device: 'web' }).catch(() => {});
        trackEvent({ event: 'song_play', song: song._id, platform: 'web' }).catch(() => {});
    };

    const playPause = (playState) => {
        setIsPlaying(playState !== undefined ? playState : !isPlaying);
    };

    const nextSong = () => {
        if (queue.length > 0) {
            const nextIndex = shuffle
                ? Math.floor(Math.random() * queue.length)
                : (currentIndex + 1) % queue.length;
            setCurrentIndex(nextIndex);
            setCurrentSong(queue[nextIndex]);
            setIsPlaying(true);
            recordPlayback(queue[nextIndex]);
        }
    };

    const prevSong = () => {
        if (queue.length > 0) {
            const prevIndex = currentIndex === 0 ? queue.length - 1 : currentIndex - 1;
            setCurrentIndex(prevIndex);
            setCurrentSong(queue[prevIndex]);
            setIsPlaying(true);
            recordPlayback(queue[prevIndex]);
        }
    };

    const setQueueAndPlay = (newQueue, startIndex = 0, source = 'player') => {
        setQueue(newQueue);
        setCurrentIndex(startIndex);
        setCurrentSong(newQueue[startIndex]);
        setIsPlaying(true);
        recordPlayback(newQueue[startIndex], source);
    };

    const value = { 
        currentSong, setCurrentSong, 
        isPlaying, setIsPlaying, playPause,
        queue, setQueue,
        currentIndex, setCurrentIndex,
        nextSong, prevSong, setQueueAndPlay,
        shuffle, setShuffle,
        repeat, setRepeat
    };

    return (
        <PlayerContext.Provider value={value}>
            {children}
        </PlayerContext.Provider>
    );
}
