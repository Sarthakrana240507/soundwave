import axios from 'axios';
import { auth } from '../config/firebase';

const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5001',
});

api.interceptors.request.use(async (config) => {
    const user = auth.currentUser;
    if (user) {
        const token = await user.getIdToken();
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
});

export const syncUser = (name) => api.post('/api/auth/sync', name ? { name } : {});
export const getProfile = () => api.get('/api/users/profile');
export const updateProfile = (payload) => api.put('/api/users/profile', payload);
export const likeSong = (songId) => api.post(`/api/users/like/${songId}`);
export const registerFcmToken = (payload) => api.post('/api/users/fcm-token', payload);

export const getSongs = () => api.get('/api/songs');
export const getArtists = () => api.get('/api/artists');
export const getAlbums = () => api.get('/api/albums');
export const getSongStreamUrl = (song) => {
    const songId = song?._id || song?.id;
    const fallbackUrl = song?.audioUrl || song?.url || '';
    const query = fallbackUrl ? `?url=${encodeURIComponent(fallbackUrl)}` : '';
    return `${api.defaults.baseURL}/api/songs/${songId}/stream${query}`;
};
export const searchSongs = (keyword) => api.get('/api/songs/search', { params: { keyword } });
export const getRecommendations = () => api.get('/api/songs/recommendations');
export const recordSongPlay = (songId, payload = {}) => api.post(`/api/songs/${songId}/play`, payload);
export const getHistory = () => api.get('/api/songs/history');

export const getMyPlaylists = () => api.get('/api/playlists/my');
export const createPlaylist = (payload) => api.post('/api/playlists', payload);
export const updatePlaylist = (id, payload) => api.put(`/api/playlists/${id}`, payload);
export const deletePlaylist = (id) => api.delete(`/api/playlists/${id}`);
export const addSongToPlaylist = (id, songId) => api.put(`/api/playlists/${id}/add`, { songId });
export const removeSongFromPlaylist = (id, songId) => api.put(`/api/playlists/${id}/remove`, { songId });

export const getDownloads = () => api.get('/api/downloads');
export const createDownload = (payload) => api.post('/api/downloads', payload);
export const deleteDownload = (id) => api.delete(`/api/downloads/${id}`);

export const getNotifications = () => api.get('/api/notifications');
export const markNotificationRead = (id) => api.put(`/api/notifications/${id}/read`);
export const createNotification = (payload) => api.post('/api/notifications', payload);

export const trackEvent = (payload) => api.post('/api/analytics/track', payload);
export const getAnalyticsDashboard = () => api.get('/api/analytics/dashboard');

export const adminCreateSong = (payload) => api.post('/api/admin/songs', payload);
export const adminUpdateSong = (id, payload) => api.put(`/api/admin/songs/${id}`, payload);
export const adminDeleteSong = (id) => api.delete(`/api/admin/songs/${id}`);
export const adminCreateArtist = (payload) => api.post('/api/admin/artists', payload);
export const adminCreateAlbum = (payload) => api.post('/api/admin/albums', payload);
export const adminListUsers = () => api.get('/api/admin/users');
export const adminUpdateUserRole = (id, isAdmin) => api.put(`/api/admin/users/${id}/role`, { isAdmin });

export default api;
