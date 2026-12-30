const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

const USERNAME = /^[A-Za-z0-9_.-]{3,20}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// bcrypt only reads the first 72 bytes of a password.
const isPassword = (p) => typeof p === 'string' && p.length >= 8 && Buffer.byteLength(p) <= 72;

router.post('/register', async (req, res) => {
  try {
    const { username, email, password } = req.body || {};
    if (typeof username !== 'string' || !USERNAME.test(username)) {
      return res.status(400).json({ error: 'Username must be 3-20 letters, numbers, dots, dashes or underscores' });
    }
    if (typeof email !== 'string' || email.length > 254 || !EMAIL.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address' });
    }
    if (!isPassword(password)) {
      return res.status(400).json({ error: 'Password must be 8-72 characters' });
    }
    const existing = await User.findOne({ $or: [{ email }, { username }] });
    if (existing) return res.status(400).json({ error: 'User already exists' });
    const hash = await bcrypt.hash(password, 10);
    const user = await User.create({ username, email, passwordHash: hash });
    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: { id: user._id, username: user.username, avatarColor: user.avatarColor }
    });
  } catch (err) {
    console.error('Register error:', err.message);
    res.status(500).json({ error: 'Registration failed' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { emailOrUsername, password } = req.body || {};
    // Strings only, so query operators such as {"$ne": null} are rejected.
    if (typeof emailOrUsername !== 'string' || typeof password !== 'string' || !emailOrUsername || !password) {
      return res.status(400).json({ error: 'Invalid credentials' });
    }
    const user = await User.findOne({
      $or: [{ email: emailOrUsername }, { username: emailOrUsername }]
    });
    if (!user) return res.status(400).json({ error: 'Invalid credentials' });
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return res.status(400).json({ error: 'Invalid credentials' });
    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: { id: user._id, username: user.username, avatarColor: user.avatarColor }
    });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(500).json({ error: 'Login failed' });
  }
});

module.exports = router;