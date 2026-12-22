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

export function emitIncidentUpdate(inc) {
  if (!io || !inc) return;
  const rooms = ['role:admin'];
  if (inc.assignedCollector) rooms.push(`user:${inc.assignedCollector}`);
  io.to(rooms).emit('incident:update', {
    id: String(inc._id),
    code: inc.code,
    status: inc.status,
    taskStatus: inc.taskStatus,
    priority: inc.priority,
    priorityScore: inc.priorityScore,
    reportCount: inc.reportCount,
    assignedCollector: inc.assignedCollector ? String(inc.assignedCollector) : null,
    sla: inc.sla ? { dueAt: inc.sla.dueAt } : null,
    at: new Date().toISOString(),
  });
}

export function emitQueueUpdate(collectorId, reason, incidentId) {
  if (!io || !collectorId) return;
  io.to(`user:${collectorId}`).emit('queue:update', {
    reason,
    incidentId: String(incidentId),
    at: new Date().toISOString(),
  });
}
