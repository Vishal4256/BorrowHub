import { io } from 'socket.io-client';
import { SOCKET_BASE_URL } from '../config/apiConfig';

export function createMessagingSocket(token) {
  return io(SOCKET_BASE_URL, {
    auth: { token },
    withCredentials: true
  });
}
