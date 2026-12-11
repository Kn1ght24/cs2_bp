import { create } from 'zustand';
import { computeMyRole } from '../constants/game';
import { apiRequest } from '../services/api';
import { loadPrefs, savePrefs } from '../services/prefs';
import { matchSocket } from '../services/socket';
import type {
  ActionAck,
  AdminAuthResponse,
  CreateInviteResponse,
  EnterRoomPayload,
  EnterRoomResponse,
  GlobalRoomsResponse,
  GlobalRoomSummary,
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
  isAdmin: boolean;
  adminEnabled: boolean;
  adminDrawerOpen: boolean;
  globalRooms: GlobalRoomSummary[];
  loadingGlobalRooms: boolean;
  serverState: PublicRoomState | null;
  enteredPasswordCache: string;
  timerSec: number;
  timerRunning: boolean;
  vetoTimerSec: number;
  vetoTimerRunning: boolean;
  soundMuted: boolean;
  toasts: ToastItem[];
  modal: ModalState;

  bootstrap: () => Promise<void>;
  enterRoom: (payload: EnterRoomPayload) => Promise<boolean>;
  exitRoom: () => Promise<void>;
  sendAction: (type: string, payload?: Record<string, unknown>) => Promise<ActionAck>;
  toggleSoundMuted: () => void;
  authenticateAdmin: (adminKey: string) => Promise<boolean>;
  logoutAdmin: () => Promise<void>;
  setAdminDrawerOpen: (open: boolean) => void;
  fetchGlobalRooms: () => Promise<void>;
  closeGlobalRoom: (targetRoomId: string) => Promise<boolean>;
  updateRoomPassword: (password: string) => Promise<boolean>;
  createRoomInvite: (opts?: {
    targetPlayerId?: string | null;
    ttlMinutes?: number;
    maxUses?: number;
  }) => Promise<CreateInviteResponse | null>;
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
          adminDrawerOpen: false,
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
        const adminFlag = get().isAdmin;
        set({
          serverState: nextState,
          roomId: nextState.roomId,
          role: computeMyRole(nextState, uid, adminFlag),
          timerSec: nextState.draft.timerSec,
          timerRunning: nextState.draft.timerRunning,
          vetoTimerSec: nextState.veto.timerSec ?? 30,
          vetoTimerRunning: Boolean(nextState.veto.timerRunning)
        });
      },
      onTick: ({ scope, timerSec, timerRunning }) => {
        // 仅更新计时器切片，避免触发主界面树全量重渲染
        if (scope === 'veto') {
          set({ vetoTimerSec: timerSec, vetoTimerRunning: timerRunning });
        } else {
          set({ timerSec, timerRunning });
        }
      },
      onNotice: ({ message, type }) => {
        get().pushToast(message, type || 'info');
      },
      onKicked: ({ reason }) => {
        set({
          connected: false,
          reconnecting: false,
          userId: null,
          roomId: null,
          role: null,
          serverState: null,
          enteredPasswordCache: '',
          adminDrawerOpen: false,
          modal: null
        });
        get().pushToast(reason || '你已被管理员移出当前房间', 'error');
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
    isAdmin: false,
    adminEnabled: true,
    adminDrawerOpen: false,
    globalRooms: [],
    loadingGlobalRooms: false,
    serverState: null,
    enteredPasswordCache: '',
    timerSec: 30,
    timerRunning: false,
    vetoTimerSec: 30,
    vetoTimerRunning: false,
    soundMuted: loadPrefs().soundMuted,
    toasts: [],
    modal: null,

    toggleSoundMuted: () => {
      const nextMuted = !get().soundMuted;
      savePrefs({ soundMuted: nextMuted });
      set({ soundMuted: nextMuted });
    },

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
    setAdminDrawerOpen: (open) => set({ adminDrawerOpen: open }),

    bootstrap: async () => {
      set({ booting: true });
      try {
        const me = await apiRequest<MeResponse>('/api/me');
        set({
          csrfToken: me.csrfToken || '',
          isAdmin: Boolean(me.isAdmin),
          adminEnabled: Boolean(me.adminEnabled)
        });
        if (me.authenticated && me.state) {
          set({
            userId: me.userId,
            roomId: me.roomId,
            serverState: me.state,
            role: computeMyRole(me.state, me.userId, Boolean(me.isAdmin)),
            timerSec: me.state.draft.timerSec,
            timerRunning: me.state.draft.timerRunning,
            vetoTimerSec: me.state.veto.timerSec ?? 30,
            vetoTimerRunning: Boolean(me.state.veto.timerRunning)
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
          avatarColor: payload.avatarColor,
          ...(payload.elo !== undefined ? { elo: payload.elo } : {}),
          ...(payload.role ? { role: payload.role } : {})
        });

        if (window.location.search) {
          window.history.replaceState(null, '', '/');
        }

        const adminFlag = Boolean(data.isAdmin);
        set({
          userId: data.userId,
          roomId: data.roomId,
          isAdmin: adminFlag,
          adminDrawerOpen: false,
          serverState: data.state,
          role: computeMyRole(data.state, data.userId, adminFlag),
          enteredPasswordCache: payload.password,
          timerSec: data.state.draft.timerSec,
          timerRunning: data.state.draft.timerRunning,
          vetoTimerSec: data.state.veto.timerSec ?? 30,
          vetoTimerRunning: Boolean(data.state.veto.timerRunning)
        });

        connectRoomSocket();
        get().pushToast(
          data.created
            ? `已创建并进入房间 #${data.roomId}`
            : adminFlag
            ? `管理员已进入房间 #${data.roomId}`
            : `已加入房间 #${data.roomId}`,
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
      let keepAdmin = false;
      try {
        const res = await apiRequest<{ ok: boolean; isAdmin?: boolean }>('/api/room/exit', {
          method: 'POST',
          csrfToken: get().csrfToken,
          body: '{}'
        });
        keepAdmin = Boolean(res?.isAdmin);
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
        isAdmin: keepAdmin,
        adminDrawerOpen: false,
        serverState: null,
        enteredPasswordCache: '',
        timerSec: 30,
        timerRunning: false,
        vetoTimerSec: 30,
        vetoTimerRunning: false,
        modal: null
      });

      try {
        const me = await apiRequest<MeResponse>('/api/me');
        set({
          csrfToken: me.csrfToken || '',
          isAdmin: Boolean(me.isAdmin),
          adminEnabled: Boolean(me.adminEnabled)
        });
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
    },

    authenticateAdmin: async (adminKey) => {
      const trimmed = adminKey.trim();
      if (!trimmed) {
        get().pushToast('请输入管理员密钥', 'warn');
        return false;
      }
      try {
        const res = await apiRequest<AdminAuthResponse>('/api/admin/auth', {
          method: 'POST',
          csrfToken: get().csrfToken,
          body: JSON.stringify({ adminKey: trimmed })
        });
        const uid = get().userId;
        set({
          isAdmin: Boolean(res.isAdmin),
          ...(res.state
            ? {
                serverState: res.state,
                role: computeMyRole(res.state, uid, Boolean(res.isAdmin))
              }
            : {})
        });
        get().pushToast('已激活管理员 / 超级裁判模式', 'success');
        return true;
      } catch (err) {
        get().pushToast(err instanceof Error ? err.message : '管理员密钥验证失败', 'error');
        return false;
      }
    },

    logoutAdmin: async () => {
      try {
        const res = await apiRequest<AdminAuthResponse>('/api/admin/logout', {
          method: 'POST',
          csrfToken: get().csrfToken,
          body: '{}'
        });
        const uid = get().userId;
        set({
          isAdmin: false,
          adminDrawerOpen: false,
          globalRooms: [],
          ...(res.state
            ? {
                serverState: res.state,
                role: computeMyRole(res.state, uid, false)
              }
            : {})
        });
        get().pushToast('已退出管理员模式', 'info');
      } catch (err) {
        get().pushToast(err instanceof Error ? err.message : '退出管理员模式失败', 'error');
      }
    },

    fetchGlobalRooms: async () => {
      set({ loadingGlobalRooms: true });
      try {
        const res = await apiRequest<GlobalRoomsResponse>('/api/admin/rooms');
        set({ globalRooms: res.rooms || [] });
      } catch (err) {
        get().pushToast(err instanceof Error ? err.message : '获取活跃房间列表失败', 'error');
      } finally {
        set({ loadingGlobalRooms: false });
      }
    },

    closeGlobalRoom: async (targetRoomId) => {
      try {
        await apiRequest<{ ok: boolean; roomId: string }>(
          `/api/admin/rooms/${encodeURIComponent(targetRoomId)}/close`,
          {
            method: 'POST',
            csrfToken: get().csrfToken,
            body: '{}'
          }
        );
        if (get().roomId === targetRoomId) {
          matchSocket.disconnect();
          set({
            connected: false,
            reconnecting: false,
            userId: null,
            roomId: null,
            role: null,
            adminDrawerOpen: false,
            serverState: null,
            enteredPasswordCache: '',
            modal: null
          });
        }
        get().pushToast(`已强制解散房间 #${targetRoomId}`, 'success');
        await get().fetchGlobalRooms();
        return true;
      } catch (err) {
        get().pushToast(err instanceof Error ? err.message : '解散房间失败', 'error');
        return false;
      }
    },

    updateRoomPassword: async (password) => {
      try {
        await apiRequest<{ ok: boolean }>('/api/admin/room/password', {
          method: 'POST',
          csrfToken: get().csrfToken,
          body: JSON.stringify({ password })
        });
        set({ enteredPasswordCache: password });
        get().pushToast('房间密码已重置，新成员需使用新密码入房', 'success');
        return true;
      } catch (err) {
        get().pushToast(err instanceof Error ? err.message : '修改房间密码失败', 'error');
        return false;
      }
    },

    createRoomInvite: async (opts = {}) => {
      try {
        const res = await apiRequest<CreateInviteResponse>('/api/admin/room/invite', {
          method: 'POST',
          csrfToken: get().csrfToken,
          body: JSON.stringify(opts)
        });
        return res;
      } catch (err) {
        get().pushToast(err instanceof Error ? err.message : '生成定向邀请失败', 'error');
        return null;
      }
    }
  };
});
