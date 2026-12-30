# WatchParty Hub

Watch YouTube together: synced playback, live chat and reactions in shared rooms.

**Live app:** https://watchparty-hub.vercel.app
The backend may sleep when idle, so the first visit can take about a minute.

## Features

- Register and log in (bcrypt password hashing, JWT)
- Public and private rooms, join by code or invite link
- Synced play, pause and seek, controlled by the host
- Host handover, member list, live chat and reactions
- Resume position saved in MongoDB
- Input validation, authenticated sockets and rate limiting

## Tech stack

| Part | Tools |
|---|---|
| Frontend | React, Vite, React Router, Socket.IO client, YouTube IFrame API |
| Backend | Node.js, Express, Socket.IO, Mongoose |
| Database | MongoDB Atlas |
| Hosting | Vercel (frontend), Render (backend) |

## How sync works

The host's player reports play, pause and seek events to the server. The server checks that the sender is the host, stores the state and sends it to the other viewers. People who join late receive the current position.

## Run locally

Needs Node.js 22 or newer and a MongoDB connection string.

```bash
git clone https://github.com/saiprakash025/watchparty-hub.git
cd watchparty-hub
```

Backend:

```bash
cd backend
npm install
cp .env.example .env   # then fill in the values
npm run dev
```

Frontend, in a second terminal:

```bash
cd frontend/watchparty-frontend
npm install
cp .env.example .env
npm run dev
```

Set these values so the two parts find each other:

- `backend/.env`: `PORT=5050`
- `frontend/watchparty-frontend/.env`: `VITE_API_URL=http://localhost:5050/api`

The backend runs on http://localhost:5050. Open the app at http://localhost:5173.

## Environment variables

| Name | Where | Purpose |
|---|---|---|
| `PORT` | backend | Server port |
| `MONGO_URI` | backend | MongoDB connection string |
| `JWT_SECRET` | backend | Signs login tokens |
| `CORS_ORIGINS` | backend | Allowed frontend addresses, comma-separated |
| `TRUST_PROXY` | backend | Number of reverse proxies in front of the server |
| `VITE_API_URL` | frontend | Backend address ending in `/api` |

## Tests

```bash
cd backend
npm test
```

The tests replace the database calls, so MongoDB is not needed.

## Limitations

- Some browsers block autoplay; viewers can use "Tap to sync".
- API rate limits are counted per server instance.
