import { io } from 'socket.io-client';
import { SERVER_URL } from './api/config';

export const socket = io(SERVER_URL, {
  autoConnect: false,
  withCredentials: true,
  // Read on every (re)connect so a new login is picked up.
  auth: (cb) => cb({ token: sessionStorage.getItem('wph_token') })
});
