let socketServer = null;

export function userRoom(userId) {
  return `user:${String(userId)}`;
}

export function setSocketServer(io) {
  socketServer = io;
}

export function emitUserEvent(userId, event, payload) {
  if (!socketServer || !userId) return false;
  socketServer.to(userRoom(userId)).emit(event, payload);
  return true;
}

export function disconnectUserSockets(userId, reason = 'session_revoked') {
  if (!socketServer || !userId) return;
  const room = userRoom(userId);
  socketServer.to(room).emit('session:revoked', { reason });
  socketServer.in(room).disconnectSockets(true);
}
