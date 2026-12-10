import { COLOR_CLASS_MAP, INVITE_TOKEN_RE, PREFS_KEY, ROOM_ID_RE } from '../constants/game';

export interface StoredPrefs {
  nickname: string;
  avatarColor: string;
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
    if (!raw) return { nickname: '', avatarColor: '#e6b800' };
    const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
    const normalizedColor = String(parsed.avatarColor || '').toLowerCase();
    return {
      nickname: typeof parsed.nickname === 'string' ? parsed.nickname.slice(0, 24) : '',
      avatarColor: COLOR_CLASS_MAP[normalizedColor] ? normalizedColor : '#e6b800'
    };
  } catch {
    return { nickname: '', avatarColor: '#e6b800' };
  }
}

export function savePrefs(prefs: StoredPrefs): void {
  try {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({
        nickname: prefs.nickname,
        avatarColor: prefs.avatarColor
      })
    );
  } catch {
    // 忽略浏览器存储配额限制
  }
}
