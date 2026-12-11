import { COLOR_CLASS_MAP, INVITE_TOKEN_RE, PREFS_KEY, ROLES, ROOM_ID_RE } from '../constants/game';

export interface StoredPrefs {
  nickname: string;
  avatarColor: string;
  elo: number;
  role: string;
  soundMuted: boolean;
}

const DEFAULT_PREFS: StoredPrefs = {
  nickname: '',
  avatarColor: '#e6b800',
  elo: 2000,
  role: ROLES[0],
  soundMuted: false
};

export function clampClientElo(raw: unknown, fallback = 2000): number {
  const parsed = Number.parseInt(String(raw ?? ''), 10);
  const base = Number.isNaN(parsed) ? fallback : parsed;
  return Math.max(500, Math.min(4000, base));
}

function randomToken(len: number, alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'): string {
  const bytes = new Uint8Array(len);
  window.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function generateRoomCode(): string {
  return `CS2-${randomToken(6)}`;
}

export function generateRoomPassword(): string {
  return randomToken(6, 'abcdefghjkmnpqrstuvwxyz23456789');
}

export function sanitizeRoomParam(raw: string | null | undefined): string {
  const cleaned = String(raw || '').trim().toUpperCase();
  return ROOM_ID_RE.test(cleaned) ? cleaned : '';
}

export function sanitizeInviteParam(raw: string | null | undefined): string {
  const cleaned = String(raw || '').trim();
  return INVITE_TOKEN_RE.test(cleaned) ? cleaned : '';
}

export function loadPrefs(): StoredPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
    const normalizedColor = String(parsed.avatarColor || '').toLowerCase();
    const roleStr = typeof parsed.role === 'string' ? parsed.role : '';
    return {
      nickname: typeof parsed.nickname === 'string' ? parsed.nickname.slice(0, 24) : '',
      avatarColor: COLOR_CLASS_MAP[normalizedColor] ? normalizedColor : '#e6b800',
      elo: parsed.elo !== undefined ? clampClientElo(parsed.elo, 2000) : 2000,
      role: (ROLES as readonly string[]).includes(roleStr) ? roleStr : ROLES[0],
      soundMuted: Boolean(parsed.soundMuted)
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(partial: Partial<StoredPrefs>): void {
  try {
    const current = loadPrefs();
    const merged: StoredPrefs = {
      nickname:
        typeof partial.nickname === 'string' ? partial.nickname.slice(0, 24) : current.nickname,
      avatarColor:
        typeof partial.avatarColor === 'string' &&
        COLOR_CLASS_MAP[partial.avatarColor.toLowerCase()]
          ? partial.avatarColor.toLowerCase()
          : current.avatarColor,
      elo: partial.elo !== undefined ? clampClientElo(partial.elo, current.elo) : current.elo,
      role:
        typeof partial.role === 'string' && (ROLES as readonly string[]).includes(partial.role)
          ? partial.role
          : current.role,
      soundMuted:
        typeof partial.soundMuted === 'boolean' ? partial.soundMuted : current.soundMuted
    };
    localStorage.setItem(PREFS_KEY, JSON.stringify(merged));
  } catch {
    // 忽略浏览器存储配额限制
  }
}
