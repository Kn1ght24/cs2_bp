import type {
  Player,
  PublicRoomState,
  TeamKey,
  UserRole,
  VetoAwaitingSide,
  VetoBan,
  VetoDecider,
  VetoPick
} from '../types/match';

export interface MapDescriptor {
  id: string;
  name: string;
  cn: string;
  activeDefault: boolean;
}

export const MAP_DESCRIPTORS: MapDescriptor[] = [
  { id: 'de_mirage', name: 'MIRAGE', cn: '荒漠迷城', activeDefault: true },
  { id: 'de_dust2', name: 'DUST II', cn: '炙热沙城 II', activeDefault: true },
  { id: 'de_inferno', name: 'INFERNO', cn: '炼狱小镇', activeDefault: true },
  { id: 'de_nuke', name: 'NUKE', cn: '核子危机', activeDefault: true },
  { id: 'de_ancient', name: 'ANCIENT', cn: '远古遗迹', activeDefault: true },
  { id: 'de_anubis', name: 'ANUBIS', cn: '阿努比斯', activeDefault: true },
  { id: 'de_cache', name: 'CACHE', cn: '死城之谜', activeDefault: true },
  { id: 'de_overpass', name: 'OVERPASS', cn: '死亡游乐园', activeDefault: false },
  { id: 'de_train', name: 'TRAIN', cn: '列车停放站', activeDefault: false },
  { id: 'de_vertigo', name: 'VERTIGO', cn: '殒命大厦', activeDefault: false },
  { id: 'de_cobblestone', name: 'COBBLESTONE', cn: '古堡激战', activeDefault: false }
];

export const AVATAR_PRESETS = [
  { id: 'gold', color: '#e6b800', label: 'GOLD' },
  { id: 'ct', color: '#4ea1f3', label: 'CT' },
  { id: 't', color: '#e89027', label: 'T' },
  { id: 'emerald', color: '#22c55e', label: 'EMERALD' },
  { id: 'crimson', color: '#f43f5e', label: 'CRIMSON' },
  { id: 'violet', color: '#a855f7', label: 'VIOLET' }
] as const;

export const COLOR_CLASS_MAP: Record<string, string> = {
  '#e6b800': 'avatar-tone-e6b800',
  '#4ea1f3': 'avatar-tone-4ea1f3',
  '#e89027': 'avatar-tone-e89027',
  '#22c55e': 'avatar-tone-22c55e',
  '#f43f5e': 'avatar-tone-f43f5e',
  '#a855f7': 'avatar-tone-a855f7',
  '#06b6d4': 'avatar-tone-06b6d4',
  '#eab308': 'avatar-tone-eab308',
  '#ef4444': 'avatar-tone-ef4444',
  '#84cc16': 'avatar-tone-84cc16'
};

export const ROLES = [
  'IGL 指挥',
  'AWP 狙击',
  'ENTRY 突破',
  'LURK 自由人',
  'SUP 辅助',
  'FLEX 全能'
] as const;

export const DRAFT_SEQUENCE: readonly TeamKey[] = ['A', 'B', 'B', 'A', 'A', 'B', 'B', 'A'];

export interface VetoStepConfig {
  index: number;
  type: 'BAN' | 'PICK';
  team: TeamKey;
  mapNum?: number;
  sidePicker?: TeamKey;
  label: string;
}

export const BO5_VETO_STEPS: readonly VetoStepConfig[] = [
  { index: 0, type: 'BAN', team: 'A', label: 'BAN 1' },
  { index: 1, type: 'BAN', team: 'B', label: 'BAN 2' },
  { index: 2, type: 'PICK', team: 'A', mapNum: 1, sidePicker: 'B', label: 'MAP 1' },
  { index: 3, type: 'PICK', team: 'B', mapNum: 2, sidePicker: 'A', label: 'MAP 2' },
  { index: 4, type: 'PICK', team: 'A', mapNum: 3, sidePicker: 'B', label: 'MAP 3' },
  { index: 5, type: 'PICK', team: 'B', mapNum: 4, sidePicker: 'A', label: 'MAP 4' }
];

export const SAFE_AVATAR_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
export const ROOM_ID_RE = /^[A-Z0-9_-]{2,24}$/;
export const PREFS_KEY = 'cs2_inhouse_prefs_v4';

export function getAvatarToneClass(hex?: string | null): string {
  const key = String(hex || '').toLowerCase();
  return COLOR_CLASS_MAP[key] || 'avatar-tone-e6b800';
}

export function getMapDescriptor(id: string): MapDescriptor | null {
  return MAP_DESCRIPTORS.find((m) => m.id === id) || null;
}

export function getPlayer(s: PublicRoomState | null, id: string | null): Player | null {
  if (!s || !id || !Array.isArray(s.players)) return null;
  return s.players.find((p) => p.id === id) || null;
}

export function getTeamName(s: PublicRoomState | null, side: TeamKey): string {
  if (!s || !s.room) return side === 'A' ? 'TEAM A' : 'TEAM B';
  return side === 'A' ? s.room.teamAName : s.room.teamBName;
}

export function resolvePickSides(pick: VetoPick, s: PublicRoomState | null) {
  const ctTeamKey: TeamKey = pick.side === 'CT' ? pick.sidePicker : pick.pickedBy;
  const tTeamKey: TeamKey = pick.side === 'T' ? pick.sidePicker : pick.pickedBy;
  return {
    ctTeamKey,
    tTeamKey,
    ctTeamName: getTeamName(s, ctTeamKey),
    tTeamName: getTeamName(s, tTeamKey)
  };
}

export function getDraftTurnTeam(s: PublicRoomState, stepIdx: number): TeamKey | null {
  const base = DRAFT_SEQUENCE[stepIdx];
  if (!base) return null;
  return s.room.firstPickTeam === 'A' ? base : base === 'A' ? 'B' : 'A';
}

export function getVetoTeam(s: PublicRoomState, logicalTeam: TeamKey): TeamKey {
  return s.room.firstVetoTeam === 'A' ? logicalTeam : logicalTeam === 'A' ? 'B' : 'A';
}

export function getDraftPool(s: PublicRoomState): Player[] {
  const picked = new Set([...s.draft.teamA, ...s.draft.teamB]);
  return s.players.filter((p) => !picked.has(p.id));
}

export function calcAvgElo(s: PublicRoomState, ids: string[]): number {
  const valid = ids.map((id) => getPlayer(s, id)).filter((p): p is Player => Boolean(p));
  if (!valid.length) return 0;
  return Math.round(valid.reduce((acc, p) => acc + (Number(p.elo) || 0), 0) / valid.length);
}

export function getEloTier(elo: number): { label: string; badgeClass: string } {
  if (elo >= 2400) return { label: 'S+', badgeClass: 'tier-badge-sp' };
  if (elo >= 2200) return { label: 'S', badgeClass: 'tier-badge-s' };
  if (elo >= 2000) return { label: 'A+', badgeClass: 'tier-badge-ap' };
  return { label: 'A', badgeClass: 'tier-badge-a' };
}

export function computeMyRole(s: PublicRoomState | null, userId: string | null): UserRole {
  if (!s || !userId) return 'spectator';
  if (s.hostUserId === userId) return 'host';
  const owned = s.players.find((p) => p.ownerUserId === userId);
  if (owned) {
    if (s.captains.A === owned.id) return 'captainA';
    if (s.captains.B === owned.id) return 'captainB';
    return 'player';
  }
  return 'spectator';
}

export function canActAsTeam(
  s: PublicRoomState | null,
  userId: string | null,
  teamKey: TeamKey
): boolean {
  if (!s || !userId) return false;
  if (s.hostUserId === userId) return true;
  const capId = s.captains[teamKey];
  const cap = capId ? getPlayer(s, capId) : null;
  return Boolean(cap && cap.ownerUserId === userId);
}

export type MapVetoStatusResult =
  | { status: 'BANNED'; data: VetoBan }
  | { status: 'PICKED'; data: VetoPick }
  | { status: 'AWAITING_SIDE'; data: VetoAwaitingSide }
  | { status: 'DECIDER'; data: VetoDecider }
  | { status: 'AVAILABLE'; data: null };

export function getMapVetoStatus(s: PublicRoomState, mapId: string): MapVetoStatusResult {
  const ban = s.veto.bans.find((b) => b.mapId === mapId);
  if (ban) return { status: 'BANNED', data: ban };
  const pick = s.veto.picks.find((p) => p.mapId === mapId);
  if (pick) return { status: 'PICKED', data: pick };
  if (s.veto.awaitingSide && s.veto.awaitingSide.mapId === mapId) {
    return { status: 'AWAITING_SIDE', data: s.veto.awaitingSide };
  }
  if (s.veto.decider && s.veto.decider.mapId === mapId) {
    return { status: 'DECIDER', data: s.veto.decider };
  }
  return { status: 'AVAILABLE', data: null };
}
