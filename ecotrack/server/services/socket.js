import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
let io;
export function initSocket(server) {
  io = new Server(server, { cors: { origin: (process.env.CLIENT_URL || 'http://localhost:5173').split(','), credentials: true } });
  io.use(async (socket, next) => {
    try {
      const payload = jwt.verify(socket.handshake.auth?.token, process.env.JWT_SECRET);
      const user = await User.findById(payload.id);
      if (!user || !user.isActive || (payload.tv ?? 0) !== (user.tokenVersion ?? 0)) throw new Error('inactive');
      socket.user = user; next();
    } catch { next(new Error('Unauthorized')); }
  });
  io.on('connection', (s) => { s.join(`user:${s.user.id}`); s.join(`role:${s.user.role}`); });
}
export const emitTo = (room, event, payload) => io?.to(room).emit(event, payload);
export const emitMany = (rooms, event, payload) => io?.to(rooms).emit(event, payload);
export const disconnectUser = (userId) => io?.in(`user:${userId}`).disconnectSockets(true);
