const admin = require('firebase-admin');
const fs = require('fs');
const path = require('path');

let serviceAccount;
try {
    const serviceAccountPath = path.join(__dirname, 'firebase-service-account.json');
    if (fs.existsSync(serviceAccountPath)) {
        serviceAccount = require(serviceAccountPath);
        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount)
        });
        console.log('Firebase Admin SDK initialized correctly.');
    } else {
        console.warn('WARNING: firebase-service-account.json not found in config/. Firebase Admin SDK NOT initialized. Authentication will fail.');
    }
} catch (error) {
    console.error('Error initializing Firebase Admin SDK:', error);
}

module.exports = admin;
