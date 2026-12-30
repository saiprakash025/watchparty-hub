const router = require('express').Router();
const Room = require('../models/Room');
const auth = require('../middleware/auth');
const mongoose = require('mongoose');
const crypto = require('crypto');

const genCode = () =>
  crypto.randomInt(36 ** 5).toString(36).padStart(5, '0').toUpperCase();

const createWithUniqueCode = async (fields, attempts = 5) => {
  for (let i = 1; ; i++) {
    try {
      return await Room.create({ ...fields, code: genCode() });
    } catch (err) {
      if (err.code !== 11000 || i >= attempts) throw err;
    }
  }
};

router.post('/', auth, async (req, res) => {
  try {
    const { name, mood, isPrivate } = req.body || {};
    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ error: 'Room name is required' });
    }

    const userId = new mongoose.Types.ObjectId(req.user.id);

    const room = await createWithUniqueCode({
      name: name.trim(),
      mood: mood || 'random',
      isPrivate: isPrivate || false,
      host: userId,
      members: [userId]
    });
    res.json(room);
  } catch (err) {
    console.error('Create room error:', err.message);
    res.status(500).json({ error: 'Could not create room' });
  }
});

router.post('/join', auth, async (req, res) => {
  try {
    const { code } = req.body || {};
    if (typeof code !== 'string' || code.trim().length === 0) {
      return res.status(400).json({ error: 'Room code is required' });
    }
    const room = await Room.findOne({ code: code.trim().toUpperCase() });
    if (!room) {
      return res.status(404).json({ error: 'Invalid room code. No room found.' });
    }
    const userId = new mongoose.Types.ObjectId(req.user.id);
    if (!room.members.includes(userId)) {
      room.members.push(userId);
      await room.save();
    }
    res.json({ room });
  } catch (err) {
    console.error('Join room error:', err.message);
    res.status(500).json({ error: 'Server error. Please try again.' });
  }
});

router.get('/', auth, async (req, res) => {
  try {
    const page = Math.max(1, Math.min(1000, parseInt(req.query.page, 10) || 1));
    const rooms = await Room.find({ isPrivate: false })
      .sort({ createdAt: -1 })
      .skip((page - 1) * 20)
      .limit(20);
    res.json(rooms);
  } catch (err) {
    console.error('List rooms error:', err.message);
    res.status(500).json({ error: 'Could not fetch rooms' });
  }
});

router.get('/:id', auth, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: 'Room not found' });
    }
    const room = await Room.findById(req.params.id);
    if (!room) return res.status(404).json({ error: 'Room not found' });
    if (room.isPrivate && !room.members.some((m) => String(m) === req.user.id)) {
      return res.status(403).json({ error: 'This room is private. Join it with its code.' });
    }
    res.json({ room: { _id: room._id, name: room.name, code: room.code, isPrivate: room.isPrivate } });
  } catch (err) {
    console.error('Get room error:', err.message);
    res.status(500).json({ error: 'Could not fetch room' });
  }
});

module.exports = router;
