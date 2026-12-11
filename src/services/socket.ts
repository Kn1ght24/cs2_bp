import { io, type Socket } from 'socket.io-client';
import type { ActionAck, PublicRoomState, TimerScope, ToastType } from '../types/match';

export interface SocketCallbacks {
  onConnect: () => void;
  onDisconnect: () => void;
  onAuthExpired: (reason: string) => void;
  onRoomFull: () => void;
  onReconnectAttempt: () => void;
  onState: (state: PublicRoomState) => void;
  onTick: (tick: { scope?: TimerScope; timerSec: number; timerRunning: boolean }) => void;
  onNotice: (notice: { message: string; type?: ToastType }) => void;
  onKicked: (payload: { reason: string; banned?: boolean }) => void;
}

class MatchSocketClient {
  private socket: Socket | null = null;

  connect(callbacks: SocketCallbacks): void {
    this.disconnect();
    const socket = io({
      withCredentials: true
    });
    this.socket = socket;

    socket.on('connect', () => {
      callbacks.onConnect();
    });

    socket.on('disconnect', () => {
      callbacks.onDisconnect();
    });

    socket.on('connect_error', (err: Error) => {
      const msg = err?.message || '';
      if (msg === 'UNAUTHORIZED' || msg === 'ROOM_NOT_FOUND') {
        this.disconnect();
        callbacks.onAuthExpired(msg);
        return;
      }
      if (msg === 'ROOM_FULL') {
        this.disconnect();
        callbacks.onRoomFull();
        return;
      }
      callbacks.onReconnectAttempt();
    });

    socket.on('room:state', (nextState: PublicRoomState | null) => {
      if (nextState) {
        callbacks.onState(nextState);
      }
    });

    socket.on('room:tick', (payload: { scope?: TimerScope; timerSec: number; timerRunning: boolean }) => {
      if (payload && typeof payload.timerSec === 'number') {
        callbacks.onTick({
          scope: payload.scope === 'veto' ? 'veto' : 'draft',
          timerSec: payload.timerSec,
          timerRunning: Boolean(payload.timerRunning)
        });
      }
    });

    socket.on('room:notice', (payload: { message?: string; type?: ToastType }) => {
      if (payload?.message) {
        callbacks.onNotice({
          message: payload.message,
          type: payload.type || 'info'
        });
      }
    });

    socket.on('room:kicked', (payload: { reason?: string; banned?: boolean }) => {
      this.disconnect();
      callbacks.onKicked({
        reason: payload?.reason || '你已被管理员移出当前房间',
        banned: Boolean(payload?.banned)
      });
    });
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
  }

  emitAction(type: string, payload: Record<string, unknown> = {}): Promise<ActionAck> {
    return new Promise((resolve) => {
      if (!this.socket || !this.socket.connected) {
        resolve({ ok: false, message: '尚未连接房间服务器，正在重连...' });
        return;
      }
      this.socket.emit('room:action', { type, payload }, (ack?: ActionAck) => {
        if (!ack || !ack.ok) {
          resolve(ack || { ok: false, message: '操作被服务端拒绝' });
          return;
        }
        resolve(ack);
      });
    });
  }
}

export const matchSocket = new MatchSocketClient();
