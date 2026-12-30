require('dotenv').config();
const express = require('express');
const http = require('http');
const crypto = require('crypto');
const cors = require('cors');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Room = require('./src/models/Room');
const User = require('./src/models/User');
const { toEmbedUrl } = require('./src/utils');

const connectDB = require('./src/config/db');
const authRoutes = require('./src/routes/auth');
const roomRoutes = require('./src/routes/rooms');
const RoomState = require('./src/models/RoomState');
const { canSendChat, forgetChatLimit } = require('./src/middleware/rateLimiter');
const { apiLimiter, authLimiter } = require('./src/middleware/rateLimiter');


const app = express();
const server = http.createServer(app);
const corsOptions = {
  // Comma-separated list, e.g. "https://app.example.com,http://localhost:5173"
  origin: (process.env.CORS_ORIGINS || 'https://watchparty-hub.vercel.app')
    .split(',')
    .map((origin) => origin.trim()),
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  credentials: true
};

connectDB();

// Behind a reverse proxy, req.ip must be the visitor's address, not the proxy's.
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));

app.use(cors(corsOptions));
app.use(express.json());
app.get('/health', (req, res) => res.json({ ok: true }));
app.use('/api/', apiLimiter);

app.use(['/api/auth/login', '/api/auth/register'], authLimiter);
app.use('/api/auth', authRoutes);
app.use('/api/rooms', roomRoutes);

const io = new Server(server, { cors: corsOptions, maxHttpBufferSize: 1e4 });

const liveRooms = new Map();
const MAX_CHAT_LENGTH = 500;
const MAX_HISTORY = 100;
const REACTIONS = ['👍', '😂', '😮', '❤️'];

// Every socket must present a valid login token; identity comes only from it.
io.use(async (socket, next) => {
  try {
    const { id } = jwt.verify(socket.handshake.auth?.token, process.env.JWT_SECRET);
    const user = await User.findById(id).select('username avatarColor');
    if (!user) return next(new Error('unauthorized'));
    socket.data.user = { id: String(user._id), username: user.username, avatarColor: user.avatarColor };
    next();
  } catch {
    next(new Error('unauthorized'));
  }
});

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const currentPosition = ({ isPlaying, position, updatedAt }) =>
  isPlaying && updatedAt ? position + (Date.now() - updatedAt) / 1000 : position;

const roomSnapshot = (info, socket) => ({
  videoUrl: info.videoUrl,
  playback: { isPlaying: info.playback.isPlaying, position: currentPosition(info.playback) },
  messages: info.messages,
  isHost: info.host === socket.id
});

// The room this socket has joined, only if the socket is its current host.
const hostedRoom = (socket) => {
  const info = liveRooms.get(socket.roomId);
  if (!info) return null;
  if (info.host !== socket.id) {
    socket.emit('room_error', { error: 'Only the host can control playback' });
    return null;
  }
  return info;
};

const persist = (roomId, { videoUrl, playback }) =>
  RoomState.findOneAndUpdate(
    { roomId },
    {
      roomId,
      videoUrl,
      position: currentPosition(playback),
      isPlaying: playback.isPlaying,
      updatedAt: new Date()
    },
    { upsert: true }
  ).catch((err) => console.error('Could not save room state:', err.message));

// At most one broadcast per 500 ms. A late event is delayed, never dropped:
// the trailing send reads the newest state.
function publishPlayback(socket, roomId, info) {
  if (info.timer) return;
  const send = () => {
    info.timer = null;
    info.lastPlayEmit = Date.now();
    socket.to(roomId).emit('playback_update', {
      isPlaying: info.playback.isPlaying,
      position: currentPosition(info.playback)
    });
    persist(roomId, info);
  };
  const wait = 500 - (Date.now() - info.lastPlayEmit);
  if (wait <= 0) send();
  else info.timer = setTimeout(send, wait);
}

function emitMembers(roomId, info) {
  io.to(roomId).emit('members_update', {
    members: [...new Set(Array.from(info.users.values(), (u) => u.username))],
    host: info.users.get(info.host)?.username
  });
}

function removeFromRoom(socket) {
  const { roomId } = socket;
  if (!roomId) return;
  socket.roomId = null;
  socket.leave(roomId);

  const info = liveRooms.get(roomId);
  if (!info) return;
  info.users.delete(socket.id);

  // Host reassignment
  if (info.host === socket.id) {
    info.host = info.users.keys().next().value || null;
    if (info.host) {
      io.to(info.host).emit('host_assigned', { message: 'You are now the host! 👑' });
    }
  }

  if (info.users.size === 0) {
    liveRooms.delete(roomId);
  } else {
    emitMembers(roomId, info);
  }
}

io.on('connection', (socket) => {
  // A bad payload or a failing handler must never take the process down.
  const on = (event, handler) => {
    socket.on(event, async (payload) => {
      try {
        if (!isObject(payload)) return;
        await handler(payload);
      } catch (err) {
        console.error(`Socket "${event}" failed:`, err);
        socket.emit('room_error', { error: 'Something went wrong' });
      }
    });
  };

  on('join_room', async ({ roomId }) => {
    if (!mongoose.isValidObjectId(roomId)) {
      return socket.emit('room_error', { error: 'Room not found' });
    }
    const { id: userId, username } = socket.data.user;
    const room = await Room.findById(roomId);
    if (!room) return socket.emit('room_error', { error: 'Room not found' });

    const isMember = room.members.some((m) => String(m) === userId);
    if (room.isPrivate && !isMember) {
      return socket.emit('room_error', { error: 'This room is private. Join it with its code.' });
    }

    const saved = await RoomState.findOne({ roomId });
    if (!socket.connected) return;
    if (socket.roomId && socket.roomId !== roomId) removeFromRoom(socket);

    if (!liveRooms.has(roomId)) {
      liveRooms.set(roomId, {
        users: new Map(),
        host: null,
        lastPlayEmit: 0,
        timer: null,
        messages: [],
        playback: { isPlaying: false, position: saved?.position || 0, updatedAt: null },
        videoUrl: toEmbedUrl(saved?.videoUrl)
      });
    }
    const info = liveRooms.get(roomId);
    socket.join(roomId);
    socket.roomId = roomId;
    info.users.set(socket.id, { username, userId });

    // The room's creator takes host when present; otherwise the first person in.
    const hostUser = info.users.get(info.host);
    const ownerId = String(room.host);
    if (!hostUser || (userId === ownerId && hostUser.userId !== ownerId)) {
      if (hostUser) io.to(info.host).emit('host_assigned', { isHost: false });
      info.host = socket.id;
    }

    socket.emit('room_state', roomSnapshot(info, socket));
    emitMembers(roomId, info);
  });

  on('chat_message', ({ message }) => {
    const { roomId } = socket;
    const info = liveRooms.get(roomId);
    const text = typeof message?.text === 'string' ? message.text.trim() : '';
    if (!info || !text) return;
    if (text.length > MAX_CHAT_LENGTH) {
      return socket.emit('chat_error', { error: `Messages are limited to ${MAX_CHAT_LENGTH} characters` });
    }
    if (!canSendChat(socket.id)) {
      return socket.emit('chat_error', { error: 'You are sending messages too fast' });
    }
    // Author, id and time are set by the server, never taken from the client.
    const { username, avatarColor } = socket.data.user;
    const chat = {
      id: crypto.randomUUID(),
      user: { username, avatarColor },
      text,
      createdAt: new Date().toISOString()
    };
    info.messages.push(chat);
    if (info.messages.length > MAX_HISTORY) info.messages.shift();
    io.to(roomId).emit('chat_message', chat);
  });

  on('playback_update', ({ playback }) => {
    const { roomId } = socket;
    const info = hostedRoom(socket);
    if (!info || !isObject(playback)) return;
    const { isPlaying, position } = playback;
    if (typeof isPlaying !== 'boolean' || !Number.isFinite(position) || position < 0) return;

    info.playback = { isPlaying, position, updatedAt: Date.now() };
    publishPlayback(socket, roomId, info);
  });

  on('video_update', ({ url: rawUrl }) => {
    const { roomId } = socket;
    const info = hostedRoom(socket);
    const url = toEmbedUrl(rawUrl);
    if (!info || !url) return;
    info.videoUrl = url;
    info.playback = { isPlaying: false, position: 0, updatedAt: null };
    persist(roomId, info);
    io.to(roomId).emit('video_update', url);
    io.to(roomId).emit('playback_update', { isPlaying: false, position: 0 });
  });

  on('seek_update', ({ position }) => {
    const { roomId } = socket;
    const info = hostedRoom(socket);
    if (!info || !Number.isFinite(position) || position < 0) return;
    info.playback.position = position;
    info.playback.updatedAt = Date.now();
    publishPlayback(socket, roomId, info);
  });

  on('transfer_host', ({ username }) => {
    const info = hostedRoom(socket);
    if (!info) return;
    const next = [...info.users].find(([sid, u]) => sid !== socket.id && u.username === username);
    if (!next) return;
    info.host = next[0];
    socket.emit('host_assigned', { isHost: false });
    io.to(info.host).emit('host_assigned', { isHost: true });
    emitMembers(socket.roomId, info);
  });

  on('reaction', ({ emoji }) => {
    if (!socket.roomId || !REACTIONS.includes(emoji) || !canSendChat(socket.id)) return;
    io.to(socket.roomId).emit('reaction', { emoji, username: socket.data.user.username });
  });

  on('leave_room', () => removeFromRoom(socket));
  socket.on('disconnect', () => {
    forgetChatLimit(socket.id);
    removeFromRoom(socket);
  });

  on('request_sync', () => {
    const info = liveRooms.get(socket.roomId);
    if (info) socket.emit('room_state', roomSnapshot(info, socket));
  });
});

const PORT = process.env.PORT || 5000;

app.get('/', (req, res) => res.send('WatchParty Hub backend is running'));

server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
