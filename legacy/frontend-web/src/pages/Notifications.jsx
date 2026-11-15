import React, { useEffect, useState } from 'react';
import { Bell, Check } from 'lucide-react';
import { getToken } from 'firebase/messaging';
import { messagingPromise } from '../config/firebase';
import { getNotifications, markNotificationRead, registerFcmToken } from '../services/api';

const Notifications = () => {
    const [notifications, setNotifications] = useState([]);
    const [loading, setLoading] = useState(true);
    const [permissionMessage, setPermissionMessage] = useState('');

    const loadNotifications = async () => {
        const { data } = await getNotifications();
        setNotifications(data);
        setLoading(false);
    };

    useEffect(() => {
        loadNotifications();
    }, []);

    const enablePush = async () => {
        const messaging = await messagingPromise;
        if (!messaging || !('Notification' in window)) {
            setPermissionMessage('Push notifications are not supported in this browser.');
            return;
        }

        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
            setPermissionMessage('Notification permission was not granted.');
            return;
        }

        const token = await getToken(messaging, {
            vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY,
        });
        await registerFcmToken({ token, platform: 'web' });
        setPermissionMessage('Push notifications enabled for this browser.');
    };

    return (
        <div className="fade-in max-w-4xl">
            <header className="mb-10">
                <h2 className="text-4xl font-bold mb-2">Notifications</h2>
                <p className="text-gray-400">New songs, playlist updates, and recommendations.</p>
                <button onClick={enablePush} className="mt-5 h-11 px-5 bg-primary text-black font-bold rounded-xl inline-flex items-center gap-2">
                    <Bell size={18} /> Enable Push
                </button>
                {permissionMessage && <p className="text-sm text-gray-400 mt-3">{permissionMessage}</p>}
            </header>

            {loading ? (
                <div className="text-gray-400">Loading notifications...</div>
            ) : (
                <div className="space-y-3">
                    {notifications.map((notification) => (
                        <div key={notification._id} className="glass-card rounded-2xl p-5 flex items-start gap-4">
                            <div className="w-10 h-10 rounded-xl bg-primary/20 text-primary flex items-center justify-center">
                                <Bell size={20} />
                            </div>
                            <div className="flex-1">
                                <h3 className="font-bold">{notification.title}</h3>
                                <p className="text-gray-400 text-sm mt-1">{notification.body}</p>
                                <p className="text-xs text-gray-600 mt-2">{new Date(notification.sentAt).toLocaleString()}</p>
                            </div>
                            {!notification.readAt && (
                                <button onClick={async () => { await markNotificationRead(notification._id); await loadNotifications(); }} className="text-gray-500 hover:text-primary">
                                    <Check size={20} />
                                </button>
                            )}
                        </div>
                    ))}

                    {notifications.length === 0 && (
                        <div className="text-gray-500 border-2 border-dashed border-white/5 rounded-2xl py-16 text-center">
                            No notifications yet
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default Notifications;
