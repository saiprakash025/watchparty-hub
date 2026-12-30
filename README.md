# WatchParty Hub

A real-time watch-party app for watching YouTube videos together from different places. The host controls playback, everyone in the room follows, and viewers talk through live chat and reactions.

It removes the "3, 2, 1, press play" routine: play, pause and seek are synchronized over Socket.IO, and late joiners receive the current position.

## Live Demo

| Service | URL | What it is |
|---|---|---|
| Frontend | https://watchparty-hub.vercel.app/login | The app you use |
| Backend | https://watchparty-hub.onrender.com | API and Socket.IO server ([health check](https://watchparty-hub.onrender.com/health)) |

> **Cold starts:** a free Render service sleeps after about 15 minutes without traffic and takes about a minute to wake. Opening the app calls the health check, and a "Waking the server" notice appears if the reply is slow.

## Features

| Feature | Description |
|---|---|
| Accounts | Register, then log in with username or email |
| Rooms | Named rooms with a mood (Random, Comedy, Horror, Chill), public or private |
| Public room list | Newest first, 20 per page |
| Joining | By room code or invite link; private rooms require joining by code |
| Synced playback | Play, pause and seek follow the host |
| Host controls | Only the host can load videos and control playback |
| Host management | Manual handover, automatic reassignment when the host leaves, and the room creator takes over on joining |
| Chat | Live messages up to 500 characters; the last 100 are shown to new joiners while the room is active |
| Reactions | 👍 😂 😮 ❤️ shown to the room as a notice |
| Members | Live member list with the host marked |
| Resume | The video and position are saved in MongoDB |

## Screenshots

_Screenshots have not been added yet. Suggested captures, saved in `docs/screenshots/`:_

- Login page
- Dashboard with public rooms
- Watch room with video and chat
- The same room in two browser windows, showing sync

## Technology Stack

**Frontend:** React 19, Vite, React Router, Axios, Socket.IO Client, YouTube IFrame Player API

**Backend:** Node.js, Express 5, Socket.IO, MongoDB with Mongoose, jsonwebtoken, bcryptjs, express-rate-limit, cors, dotenv

**Tooling:** ESLint, Nodemon, Node's built-in test runner, GitHub Actions

## Architecture

```mermaid
flowchart LR
    U[Browser: React app] -->|REST with Bearer token| A[Express API]
    U <-->|Socket.IO with token| S[Socket.IO server]
    U -->|IFrame Player API| Y[YouTube]
    A --> D[(MongoDB)]
    S --> D
    S --- M[In-memory live rooms]
```

The Express API and Socket.IO server run in the same Node.js process.

1. **Authentication:** register or login returns a JWT valid for 7 days. The browser keeps it in `sessionStorage` and sends it on REST requests and in the Socket.IO handshake.
2. **Joining:** the client connects and sends `join_room`. The server checks the room and, for private rooms, membership.
3. **Playback:** the host's player events go to the server, which checks the sender is the host, stores the state and broadcasts it to the other viewers.
4. **Chat and reactions:** the server validates and rate-limits them, sets the author, and broadcasts to the room.

MongoDB stores users, rooms and playback state. Members, hosts and chat history for active rooms live in server memory.

## Project Structure

```
watchparty-hub/
├── .github/workflows/ci.yml      # Backend tests and frontend build
├── backend/
│   ├── server.js                 # Express app and Socket.IO events
│   ├── src/
│   │   ├── config/db.js          # MongoDB connection
│   │   ├── middleware/           # auth.js, rateLimiter.js
│   │   ├── models/               # User.js, Room.js, RoomState.js
│   │   ├── routes/               # auth.js, rooms.js
│   │   └── utils.js              # YouTube embed URL check
│   └── test/                     # server.test.js, database stubs
└── frontend/watchparty-frontend/
    ├── public/                   # Icons and illustration
    ├── src/
    │   ├── api/                  # Axios client and server URLs
    │   ├── context/AuthContext.jsx
    │   ├── pages/                # Login, Register, Dashboard, JoinPage, RoomPage
    │   ├── socket.js             # Socket.IO client
    │   ├── useYouTubePlayer.js   # YouTube player hook
    │   ├── WakeNotice.jsx        # Cold-start notice
    │   └── App.jsx               # Routes
    ├── vercel.json               # Rewrites for client-side routing
    └── vite.config.js
```

## Installation and Setup

### Prerequisites

- Node.js 22 or newer
- A MongoDB database (local or Atlas)

### 1. Clone

```bash
git clone https://github.com/saiprakash025/watchparty-hub.git
cd watchparty-hub
```

### 2. Backend

```bash
cd backend
npm install
cp .env.example .env
```

Edit `backend/.env`:

```env
PORT=5050
MONGO_URI=your_mongodb_connection_string
JWT_SECRET=your_long_random_secret
CORS_ORIGINS=http://localhost:5173
TRUST_PROXY=1
```

```bash
npm run dev
```

### 3. Frontend

In a second terminal, from the project root:

```bash
cd frontend/watchparty-frontend
npm install
cp .env.example .env
```

Edit `frontend/watchparty-frontend/.env`:

```env
VITE_API_URL=http://localhost:5050/api
```

```bash
npm run dev
```

Open http://localhost:5173. The backend runs on http://localhost:5050.

## Environment Variables

| Variable | File | Purpose |
|---|---|---|
| `PORT` | `backend/.env` | Server port (code default: 5000; this guide uses 5050) |
| `MONGO_URI` | `backend/.env` | MongoDB connection string |
| `JWT_SECRET` | `backend/.env` | Signs and verifies login tokens |
| `CORS_ORIGINS` | `backend/.env` | Comma-separated frontend addresses, no trailing slash. Defaults to the Vercel app |
| `TRUST_PROXY` | `backend/.env` | Number of reverse proxies, used to find the visitor's IP (default: 1) |
| `VITE_API_URL` | `frontend/watchparty-frontend/.env` | Backend address ending in `/api`. Required for builds |

Never commit `.env` files. `VITE_` values are visible in the browser, so they must not hold secrets.

## How to Use

1. Open the app and register, or log in.
2. On the dashboard, enter a room name, choose a mood, optionally tick **Private Room**, and select **Create Watch Room**.
3. Share the room code, or select **Copy invite link**.
4. Your friend opens the link, or enters the code under **Join by Code**. Public rooms can also be opened from the list.
5. As host, paste a `youtube.com/watch?v=...` or `youtu.be/...` link and select **Load**.
6. Press play. Everyone follows your play, pause and seek. Viewers can select **Tap to sync** if their player falls behind or autoplay is blocked.
7. Chat and send reactions from the side panel.
8. To hand over control, click a member's name.

## Real-Time Synchronization

Each socket connection must present a valid token. The client sends `join_room` on every connect, so it rejoins after a dropped connection.

**Client to server**

| Event | Purpose |
|---|---|
| `join_room` | Join a room |
| `leave_room` | Leave the current room |
| `request_sync` | Ask for the room state (supported by the server; the current UI does not send it) |
| `video_update` | Load a video (host) |
| `playback_update` | Play or pause with position (host) |
| `seek_update` | Jump to a position (host) |
| `transfer_host` | Make another member host (host) |
| `chat_message` | Send a message |
| `reaction` | Send a reaction |

**Server to client**

| Event | Purpose |
|---|---|
| `room_state` | Video, playback, chat history and host flag on joining |
| `video_update` | New video |
| `playback_update` | Play state and position, including after seeks |
| `members_update` | Member names and host |
| `host_assigned` | Host status changed |
| `chat_message` | New message |
| `reaction` | New reaction |
| `room_error` / `chat_error` | Rejected action |

Playback broadcasts are limited to one per 500 ms; a later change is delayed, not dropped. The host's client checks once a second for seeks and refreshes the position every 15 seconds while playing.

## API Documentation

Base path: `/api`. Errors are returned as `{ "error": "message" }`.

| Method | Path | Auth | Request | Success response |
|---|---|---|---|---|
| POST | `/api/auth/register` | No | `username`, `email`, `password` | `{ token, user: { id, username, avatarColor } }` |
| POST | `/api/auth/login` | No | `emailOrUsername`, `password` | Same as register |
| POST | `/api/rooms` | Yes | `name`, optional `mood`, `isPrivate` | Room document |
| POST | `/api/rooms/join` | Yes | `code` | `{ room }` |
| GET | `/api/rooms?page=1` | Yes | None | Array of public rooms |
| GET | `/api/rooms/:id` | Yes | None | `{ room: { _id, name, code, isPrivate } }` |

Outside the base path, `GET /health` returns `{ "ok": true }` and `GET /` returns a status message.

Authenticated requests send `Authorization: Bearer <token>`.

Example login request body:

```json
{ "emailOrUsername": "your_username", "password": "your_password" }
```

| Status | When |
|---|---|
| 400 | Invalid input, existing user, wrong credentials, or missing room name or code |
| 401 | Missing, invalid or expired token |
| 403 | Private room the user has not joined |
| 404 | Room or room code not found |
| 429 | Rate limit reached |
| 500 | Server-side failure |

## Security

- Passwords are hashed with bcrypt.
- Room REST routes and socket connections require a JWT; socket identity comes only from the token.
- Registration checks username (3–20 characters), email format and password length (8–72).
- Socket payloads are validated, and only YouTube embed URLs are accepted.
- Rate limits: 100 API requests per 15 minutes per IP; 10 failed login or registration attempts per 15 minutes; 5 chat messages or reactions per 5 seconds per connection.
- Allowed origins are set through `CORS_ORIGINS`.

These measures reduce common risks; the project has not had an independent security audit.

## Testing

```bash
cd backend
npm test
```

The test starts the server with stubbed database calls on port 5099. It covers socket authentication, private room access, host-only control, URL rejection, chat messages, playback delivery, host reassignment, join by code, room lookup, input validation and CORS. It does not cover a real database, a successful login or the browser UI.

Frontend checks, from `frontend/watchparty-frontend`:

```bash
npm run lint
npm run build
```

There are no frontend tests. GitHub Actions runs the backend tests and the frontend build on pushes and pull requests.

## Deployment

| Part | Platform | Settings |
|---|---|---|
| Frontend | Vercel | Root directory `frontend/watchparty-frontend`; set `VITE_API_URL=https://watchparty-hub.onrender.com/api` |
| Backend | Render | Root directory `backend`; build `npm install`; start `npm start`; set `MONGO_URI`, `JWT_SECRET`, `CORS_ORIGINS=https://watchparty-hub.vercel.app`, `TRUST_PROXY` |
| Database | MongoDB Atlas | Allow connections from the backend's outbound IP addresses |

The frontend calls the REST API at `VITE_API_URL` and connects Socket.IO to the same host without `/api`. Render provides `PORT`. Redeploy the frontend after changing `VITE_API_URL`.

## Limitations

- Live rooms are held in one process, so only one backend instance is supported.
- Chat history is lost when a room empties or the server restarts.
- Rooms cannot be edited or deleted from the app.
- Only YouTube is supported.
- Autoplay restrictions can require viewers to tap to sync.
- Tokens in `sessionStorage` are cleared when the tab closes and cannot be revoked before expiry.
- Errors are only logged to the console.

## Future Improvements

- Redis-based shared state for multiple instances
- Persistent chat history
- Clearer connection status and reconnection feedback
- Room editing and deletion
- Support for more video platforms
- Error monitoring and frontend tests

## Author and License

Maintained by [saiprakash025](https://github.com/saiprakash025).

The backend `package.json` declares the ISC license. The repository has no separate `LICENSE` file.
