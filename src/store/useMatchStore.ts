import { create } from 'zustand';
import { computeMyRole } from '../constants/game';
import { apiRequest } from '../services/api';
import { savePrefs } from '../services/prefs';
import { matchSocket } from '../services/socket';
import type {
  ActionAck,
  EnterRoomPayload,
  EnterRoomResponse,
  MeResponse,
  ModalState,
  PublicRoomState,
  ToastItem,
  ToastType,
  UserRole
} from '../types/match';

interface MatchStore {
  booting: boolean;
  entering: boolean;
  csrfToken: string;
  connected: boolean;
  reconnecting: boolean;
  userId: string | null;
  roomId: string | null;
  role: UserRole | null;
  serverState: PublicRoomState | null;
  enteredPasswordCache: string;
  timerSec: number;
  timerRunning: boolean;
  toasts: ToastItem[];
  modal: ModalState;

  bootstrap: () => Promise<void>;
  enterRoom: (payload: EnterRoomPayload) => Promise<boolean>;
  exitRoom: () => Promise<void>;
  sendAction: (type: string, payload?: Record<string, unknown>) => Promise<ActionAck>;
  pushToast: (message: string, type?: ToastType) => void;
  dismissToast: (id: string) => void;
  openModal: (modal: ModalState) => void;
  closeModal: () => void;
}

let toastSeq = 0;

export const useMatchStore = create<MatchStore>((set, get) => {
  const connectRoomSocket = () => {
    matchSocket.connect({
      onConnect: () => {
        set({ connected: true, reconnecting: false });
      },
      onDisconnect: () => {
        const hasRoom = Boolean(get().serverState);
        set({ connected: false, reconnecting: hasRoom });
      },
      onAuthExpired: () => {
        set({
          connected: false,
          reconnecting: false,
          userId: null,
          roomId: null,
          role: null,
          serverState: null,
          modal: null
        });
        get().pushToast('房间会话已失效或房间已过期，请重新进入', 'warn');
      },
      onRoomFull: () => {
        set({ connected: false, reconnecting: false });
        get().pushToast('房间实时连接数已达上限', 'error');
      },
      onReconnectAttempt: () => {
        set({ connected: false, reconnecting: true });
      },
      onState: (nextState) => {
        const uid = get().userId;
        set({
          serverState: nextState,
          roomId: nextState.roomId,
          role: computeMyRole(nextState, uid),
          timerSec: nextState.draft.timerSec,
          timerRunning: nextState.draft.timerRunning
        });
      },
      onTick: ({ timerSec, timerRunning }) => {
        // 仅更新计时器切片，避免触发主界面树全量重渲染
        set({ timerSec, timerRunning });
      },
      onNotice: ({ message, type }) => {
        get().pushToast(message, type || 'info');
      }
    });
  };

  return {
    booting: true,
    entering: false,
    csrfToken: '',
    connected: false,
    reconnecting: false,
    userId: null,
    roomId: null,
    role: null,
    serverState: null,
    enteredPasswordCache: '',
    timerSec: 30,
    timerRunning: false,
    toasts: [],
    modal: null,

    pushToast: (message, type = 'info') => {
      const id = `toast_${++toastSeq}`;
      set((state) => ({
        toasts: [...state.toasts.slice(-2), { id, message, type }]
      }));
      window.setTimeout(() => {
        get().dismissToast(id);
      }, 2800);
    },

    dismissToast: (id) => {
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id)
      }));
    },

    openModal: (modal) => set({ modal }),
    closeModal: () => set({ modal: null }),

    bootstrap: async () => {
      set({ booting: true });
      try {
        const me = await apiRequest<MeResponse>('/api/me');
        set({ csrfToken: me.csrfToken || '' });
        if (me.authenticated && me.state) {
          set({
            userId: me.userId,
            roomId: me.roomId,
            serverState: me.state,
            role: computeMyRole(me.state, me.userId),
            timerSec: me.state.draft.timerSec,
            timerRunning: me.state.draft.timerRunning
          });
          connectRoomSocket();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '初始化会话失败';
        get().pushToast(msg, 'error');
      } finally {
        set({ booting: false });
      }
    },

    enterRoom: async (payload) => {
      if (get().entering) return false;
      set({ entering: true });
      try {
        const data = await apiRequest<EnterRoomResponse>('/api/room/enter', {
          method: 'POST',
          csrfToken: get().csrfToken,
          body: JSON.stringify(payload)
        });

        savePrefs({
          nickname: payload.nickname,
          avatarColor: payload.avatarColor
        });

        if (window.location.search) {
          window.history.replaceState(null, '', '/');
        }

        set({
          userId: data.userId,
          roomId: data.roomId,
          serverState: data.state,
          role: computeMyRole(data.state, data.userId),
          enteredPasswordCache: payload.password,
          timerSec: data.state.draft.timerSec,
          timerRunning: data.state.draft.timerRunning
        });

        connectRoomSocket();
        get().pushToast(
          data.created ? `已创建并进入房间 #${data.roomId}` : `已加入房间 #${data.roomId}`,
          'success'
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '进入房间失败';
        get().pushToast(msg, 'error');
        return false;
      } finally {
        set({ entering: false });
      }
    },

    exitRoom: async () => {
      try {
        await apiRequest('/api/room/exit', {
          method: 'POST',
          csrfToken: get().csrfToken,
          body: '{}'
        });
      } catch {
        // 即使服务端已过期仍清理本地会话视图
      }

      matchSocket.disconnect();
      set({
        connected: false,
        reconnecting: false,
        userId: null,
        roomId: null,
        role: null,
        serverState: null,
        enteredPasswordCache: '',
        timerSec: 30,
        timerRunning: false,
        modal: null
      });

      try {
        const me = await apiRequest<MeResponse>('/api/me');
        set({ csrfToken: me.csrfToken || '' });
      } catch {
        // 忽略重新获取匿名 CSRF 的瞬时异常
      }
    },

    sendAction: async (type, payload = {}) => {
      const ack = await matchSocket.emitAction(type, payload);
      if (!ack.ok) {
        get().pushToast(ack.message || '操作被服务端拒绝', 'warn');
      }
      return ack;
    }
  };
});
