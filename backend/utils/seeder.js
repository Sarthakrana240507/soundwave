const axios = require('axios');
const Song = require('../models/SongModel');
const Artist = require('../models/ArtistModel');
const Album = require('../models/AlbumModel');
const dotenv = require('dotenv');
const connectDB = require('../config/db');

dotenv.config();

const JAMENDO_API_URL = 'https://api.jamendo.com/v3.0/tracks/';
const CLIENT_ID = process.env.JAMENDO_CLIENT_ID || '5e76a666';

const fallbackTracks = [
    {
        name: 'SoundHelix Song 1',
        artist_name: 'SoundHelix',
        artist_image: 'https://www.soundhelix.com/examples/cover.jpg',
        album_name: 'Open Audio Sessions',
        duration: 372,
        audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
        album_image: 'https://placehold.co/600x600/1db954/ffffff?text=SoundWave',
        image: 'https://placehold.co/600x600/1db954/ffffff?text=SoundWave',
        stats: { popularity_total: 98 },
        musicinfo: { genre: 'Electronic' },
    },
    {
        name: 'SoundHelix Song 2',
        artist_name: 'SoundHelix',
        artist_image: 'https://www.soundhelix.com/examples/cover.jpg',
        album_name: 'Open Audio Sessions',
        duration: 345,
        audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3',
        album_image: 'https://placehold.co/600x600/2563eb/ffffff?text=New+Wave',
        image: 'https://placehold.co/600x600/2563eb/ffffff?text=New+Wave',
        stats: { popularity_total: 92 },
        musicinfo: { genre: 'Pop' },
    },
    {
        name: 'SoundHelix Song 3',
        artist_name: 'SoundHelix',
        artist_image: 'https://www.soundhelix.com/examples/cover.jpg',
        album_name: 'Night Drive',
        duration: 342,
        audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3',
        album_image: 'https://placehold.co/600x600/f97316/ffffff?text=Night+Drive',
        image: 'https://placehold.co/600x600/f97316/ffffff?text=Night+Drive',
        stats: { popularity_total: 88 },
        musicinfo: { genre: 'Chill' },
    },
    {
        name: 'SoundHelix Song 4',
        artist_name: 'SoundHelix',
        artist_image: 'https://www.soundhelix.com/examples/cover.jpg',
        album_name: 'Night Drive',
        duration: 305,
        audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-4.mp3',
        album_image: 'https://placehold.co/600x600/7c3aed/ffffff?text=Midnight',
        image: 'https://placehold.co/600x600/7c3aed/ffffff?text=Midnight',
        stats: { popularity_total: 84 },
        musicinfo: { genre: 'Ambient' },
    },
    {
        name: 'SoundHelix Song 5',
        artist_name: 'SoundHelix',
        artist_image: 'https://www.soundhelix.com/examples/cover.jpg',
        album_name: 'Morning Beats',
        duration: 318,
        audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-5.mp3',
        album_image: 'https://placehold.co/600x600/0f766e/ffffff?text=Morning+Beats',
        image: 'https://placehold.co/600x600/0f766e/ffffff?text=Morning+Beats',
        stats: { popularity_total: 80 },
        musicinfo: { genre: 'Acoustic' },
    },
    {
        name: 'SoundHelix Song 6',
        artist_name: 'SoundHelix',
        artist_image: 'https://www.soundhelix.com/examples/cover.jpg',
        album_name: 'Guitar Room',
        duration: 322,
        audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-6.mp3',
        album_image: 'https://placehold.co/600x600/be123c/ffffff?text=Rock',
        image: 'https://placehold.co/600x600/be123c/ffffff?text=Rock',
        stats: { popularity_total: 76 },
        musicinfo: { genre: 'Rock' },
    },
    {
        name: 'SoundHelix Song 7',
        artist_name: 'SoundHelix',
        artist_image: 'https://www.soundhelix.com/examples/cover.jpg',
        album_name: 'Blue Notes',
        duration: 311,
        audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-7.mp3',
        album_image: 'https://placehold.co/600x600/0369a1/ffffff?text=Jazz',
        image: 'https://placehold.co/600x600/0369a1/ffffff?text=Jazz',
        stats: { popularity_total: 72 },
        musicinfo: { genre: 'Jazz' },
    },
    {
        name: 'SoundHelix Song 8',
        artist_name: 'SoundHelix',
        artist_image: 'https://www.soundhelix.com/examples/cover.jpg',
        album_name: 'Street Pulse',
        duration: 344,
        audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-8.mp3',
        album_image: 'https://placehold.co/600x600/9333ea/ffffff?text=Hip+Hop',
        image: 'https://placehold.co/600x600/9333ea/ffffff?text=Hip+Hop',
        stats: { popularity_total: 70 },
        musicinfo: { genre: 'Hip Hop' },
    },
    {
        name: 'SoundHelix Song 9',
        artist_name: 'SoundHelix',
        artist_image: 'https://www.soundhelix.com/examples/cover.jpg',
        album_name: 'Concert Hall',
        duration: 303,
        audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-9.mp3',
        album_image: 'https://placehold.co/600x600/92400e/ffffff?text=Classical',
        image: 'https://placehold.co/600x600/92400e/ffffff?text=Classical',
        stats: { popularity_total: 68 },
        musicinfo: { genre: 'Classical' },
    },
];

const getTracks = async () => {
    try {
        const response = await axios.get(JAMENDO_API_URL, {
            params: {
                client_id: CLIENT_ID,
                format: 'json',
                limit: 50,
                include: 'musicinfo',
                audioformat: 'mp32',
                order: 'popularity_total_desc',
            },
            timeout: 12000,
        });

        if (response.data?.results?.length) {
            return response.data.results;
        }
    } catch (error) {
        console.warn(`Jamendo fetch failed, using bundled sample catalog: ${error.message}`);
    }

    return fallbackTracks;
};

const getGenre = (track) => {
    const genre = track.musicinfo?.genre;
    if (Array.isArray(genre)) return genre[0];
    return genre || 'Pop';
};

const seedMusic = async () => {
    try {
        await connectDB();

        console.log('Clearing existing music catalog...');
        await Song.deleteMany();
        await Artist.deleteMany();
        await Album.deleteMany();

        const tracks = await getTracks();
        console.log(`Seeding ${tracks.length} tracks...`);

        const albumMap = new Map();

        for (const track of tracks) {
            const genre = getGenre(track);
            const artist = await Artist.findOneAndUpdate(
                { name: track.artist_name },
                {
                    name: track.artist_name,
                    image: track.artist_image || track.album_image || track.image || 'https://placehold.co/600x600/111827/ffffff?text=Artist',
                    genres: [genre],
                    popularity: track.stats?.popularity_total || 0,
                },
                { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true },
            );

            const albumKey = `${track.album_name || 'Singles'}-${artist._id}`;
            let album = albumMap.get(albumKey);
            if (!album) {
                album = await Album.create({
                    title: track.album_name || 'Singles',
                    artist: track.artist_name,
                    artistRef: artist._id,
                    coverImage: track.album_image || track.image || 'https://placehold.co/600x600/111827/ffffff?text=Album',
                    genre,
                    releaseDate: new Date(),
                });
                albumMap.set(albumKey, album);
            }

            const song = await Song.create({
                title: track.name,
                artist: track.artist_name,
                artistRef: artist._id,
                album: album.title,
                albumRef: album._id,
                duration: track.duration,
                url: track.audio,
                coverImage: track.album_image || track.image || album.coverImage,
                popularity: track.stats?.popularity_total || 0,
                genre,
                isPublished: true,
            });

            album.songs.push(song._id);
            await album.save();
        }

        console.log('Seeding completed successfully.');
        process.exit();
    } catch (error) {
        console.error(`Error seeding music: ${error.message}`);
        process.exit(1);
    }
};

seedMusic();
