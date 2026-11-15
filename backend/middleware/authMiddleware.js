const admin = require('../config/firebase');
const User = require('../models/UserModel');

const protect = async (req, res, next) => {
    let token;

    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
        try {
            token = req.headers.authorization.split(' ')[1];
            
            // Verify token with Firebase Admin
            const decodedToken = await admin.auth().verifyIdToken(token);
            
            // Find user in MongoDB using the Firebase UID
            req.user = await User.findOne({ firebaseUid: decodedToken.uid });
            
            if (!req.user) {
                res.status(401);
                throw new Error('User profile not found in database. Please sync your account.');
            }

            next();
        } catch (error) {
            console.error('Auth middleware error:', error);
            res.status(401);
            throw new Error('Not authorized, token failed');
        }
    }

    if (!token) {
        res.status(401);
        throw new Error('Not authorized, no token');
    }
};

const adminMiddleware = (req, res, next) => {
    if (req.user && req.user.isAdmin) {
        next();
    } else {
        res.status(401);
        throw new Error('Not authorized as an admin');
    }
};

module.exports = { protect, admin: adminMiddleware };
