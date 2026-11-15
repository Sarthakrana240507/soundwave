const User = require('../models/UserModel');
const admin = require('../config/firebase');

// @desc    Sync Firebase User to MongoDB
// @route   POST /api/auth/sync
// @access  Public (Requires Firebase Token)
const syncUser = async (req, res) => {
    let token;

    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
        token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
        res.status(401);
        throw new Error('Not authorized, no token');
    }

    try {
        const decodedToken = await admin.auth().verifyIdToken(token);
        const { uid, email, name, picture } = decodedToken;

        let user = await User.findOne({ firebaseUid: uid });

        if (!user) {
            // First time login - Create user profile in MongoDB
            user = await User.create({
                firebaseUid: uid,
                name: name || req.body.name || email.split('@')[0],
                email: email,
                avatar: picture || 'https://res.cloudinary.com/demo/image/upload/v1625211149/sample.jpg'
            });
            res.status(201).json(user);
        } else {
            // User already exists
            res.status(200).json(user);
        }
    } catch (error) {
        console.error('Error syncing user:', error);
        res.status(401);
        throw new Error('Invalid Firebase token');
    }
};

module.exports = { syncUser };
