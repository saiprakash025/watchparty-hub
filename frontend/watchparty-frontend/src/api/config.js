export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
// Socket.IO is served from the same host, without the /api suffix.
export const SERVER_URL = API_URL.replace(/\/api\/?$/, '');
