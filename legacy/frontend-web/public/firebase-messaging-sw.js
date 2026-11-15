importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

self.addEventListener('push', (event) => {
    const payload = event.data ? event.data.json() : {};
    const title = payload.notification?.title || 'SoundWave';
    const options = {
        body: payload.notification?.body || 'You have a new update.',
        icon: '/favicon.svg',
        data: payload.data || {},
    };

    event.waitUntil(self.registration.showNotification(title, options));
});
