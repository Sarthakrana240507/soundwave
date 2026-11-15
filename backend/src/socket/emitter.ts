import type { Server } from 'socket.io';

/** Lets services push real-time events without importing the socket server (and without it existing in tests/CLI scripts). */
let io: Server | null = null;
export const setIo = (s: Server | null) => {
  io = s;
};
export const emitToUser = (userId: string, event: string, payload: unknown) => void io?.to(`user:${userId}`).emit(event, payload);
export const emitToRoom = (room: string, event: string, payload: unknown) => void io?.to(room).emit(event, payload);
