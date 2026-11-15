const Download = require('../models/DownloadModel');
const Song = require('../models/SongModel');
const AnalyticsEvent = require('../models/AnalyticsEventModel');

// @desc    List user's offline downloads
// @route   GET /api/downloads
// @access  Private
const getDownloads = async (req, res) => {
    const downloads = await Download.find({ user: req.user._id, status: { $ne: 'deleted' } })
        .populate('song')
        .sort({ downloadedAt: -1 });

    res.json(downloads);
};

// @desc    Create or refresh a download record
// @route   POST /api/downloads
// @access  Private
const createDownload = async (req, res) => {
    const { songId, deviceId, deviceName, platform = 'web', localUri } = req.body;

    if (!songId || !deviceId) {
        res.status(400);
        throw new Error('songId and deviceId are required');
    }

    const song = await Song.findById(songId);
    if (!song) {
        res.status(404);
        throw new Error('Song not found');
    }

    const download = await Download.findOneAndUpdate(
        { user: req.user._id, song: songId, deviceId },
        {
            user: req.user._id,
            song: songId,
            deviceId,
            deviceName,
            platform,
            localUri,
            status: 'ready',
            downloadedAt: new Date(),
            lastValidatedAt: new Date(),
        },
        { new: true, upsert: true, setDefaultsOnInsert: true },
    ).populate('song');

    await AnalyticsEvent.create({
        user: req.user._id,
        song: songId,
        event: 'download_create',
        platform,
    });

    res.status(201).json(download);
};

// @desc    Delete a download record
// @route   DELETE /api/downloads/:id
// @access  Private
const deleteDownload = async (req, res) => {
    const download = await Download.findOne({ _id: req.params.id, user: req.user._id });

    if (!download) {
        res.status(404);
        throw new Error('Download not found');
    }

    download.status = 'deleted';
    await download.save();

    res.json({ message: 'Download removed from this device' });
};

module.exports = { getDownloads, createDownload, deleteDownload };
