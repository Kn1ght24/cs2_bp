import type {
  MapScoreRecord,
  MvpVote,
  PickemOutcome,
  PickemScoreOption,
  PickemVote,
  Player,
  PublicRoomState,
  SeriesFormat,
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

export const MAX_PLAYERS = 10;
export const MAX_PLAYERS_1V1 = 16;
export const MAX_SPECTATORS = 6;
export const DUEL_MAX_ROUNDS = 7;

export const DUEL_PRESET_MAPS = [
  'aim_map',
  'aim_redline',
  'am_grass',
  'de_mirage 中路',
  'de_dust2 A大'
] as const;

export const DUEL_PRESET_RULES = [
  'MR8 (先拿9分)',
  'MR12 (先拿13分)',
  'AK·M4 步枪局 (MR8)',
  'AWP 单挑局 (MR8)'
] as const;

export const DRAFT_SEQUENCE: readonly TeamKey[] = ['A', 'B', 'B', 'A', 'A', 'B', 'B', 'A'];
export const PICKEM_SCORE_OPTIONS: readonly PickemScoreOption[] = ['3-0', '3-1', '3-2'];
export const PICKEM_SCORE_OPTIONS_BY_FORMAT: Record<SeriesFormat, readonly PickemScoreOption[]> = {
  BO3: ['2-0', '2-1'],
  BO5: ['3-0', '3-1', '3-2'],
  '1V1': []
};

export interface VetoStepConfig {
  index: number;
  type: 'BAN' | 'PICK';
  team: TeamKey;
  mapNum?: number;
  sidePicker?: TeamKey;
  label: string;
}

export const BO3_VETO_STEPS: readonly VetoStepConfig[] = [
  { index: 0, type: 'BAN', team: 'A', label: 'BAN 1' },
  { index: 1, type: 'BAN', team: 'B', label: 'BAN 2' },
  { index: 2, type: 'PICK', team: 'A', mapNum: 1, sidePicker: 'B', label: 'MAP 1' },
  { index: 3, type: 'PICK', team: 'B', mapNum: 2, sidePicker: 'A', label: 'MAP 2' },
  { index: 4, type: 'BAN', team: 'A', label: 'BAN 3' },
  { index: 5, type: 'BAN', team: 'B', label: 'BAN 4' }
];

export const BO5_VETO_STEPS: readonly VetoStepConfig[] = [
  { index: 0, type: 'BAN', team: 'A', label: 'BAN 1' },
  { index: 1, type: 'BAN', team: 'B', label: 'BAN 2' },
  { index: 2, type: 'PICK', team: 'A', mapNum: 1, sidePicker: 'B', label: 'MAP 1' },
  { index: 3, type: 'PICK', team: 'B', mapNum: 2, sidePicker: 'A', label: 'MAP 2' },
  { index: 4, type: 'PICK', team: 'A', mapNum: 3, sidePicker: 'B', label: 'MAP 3' },
  { index: 5, type: 'PICK', team: 'B', mapNum: 4, sidePicker: 'A', label: 'MAP 4' }
];

export function getSeriesFormat(s: PublicRoomState | null | undefined): SeriesFormat {
  const fmt = s?.room?.seriesFormat;
  if (fmt === 'BO3' || fmt === '1V1') return fmt;
  return 'BO5';
}

export function isDuelFormat(s: PublicRoomState | null | undefined): boolean {
  return getSeriesFormat(s) === '1V1';
}

export function getMaxPlayers(s: PublicRoomState | null | undefined): number {
  if (s?.maxPlayers && s.maxPlayers > 0) return s.maxPlayers;
  return isDuelFormat(s) ? MAX_PLAYERS_1V1 : MAX_PLAYERS;
}

export function isMatchStarted(s: PublicRoomState | null | undefined): boolean {
  return Boolean(s?.draft?.started || s?.duel?.started);
}

export function getRecommendedSwissRounds(playerCount: number): number {
  if (playerCount <= 2) return 1;
  return Math.max(1, Math.min(DUEL_MAX_ROUNDS, Math.ceil(Math.log2(playerCount))));
}

export function estimateDuelRatingDelta(
  r1: number,
  r2: number,
  score1: number,
  score2: number
): { winnerNum: 1 | 2; delta: number; multiplier: number } | null {
  if (!Number.isInteger(score1) || !Number.isInteger(score2) || score1 === score2) {
    return null;
  }
  const winnerNum = score1 > score2 ? 1 : 2;
  const rW = winnerNum === 1 ? r1 : r2;
  const rL = winnerNum === 1 ? r2 : r1;
  const expectedWin = 1 / (1 + Math.pow(10, (rL - rW) / 400));
  const maxScore = Math.max(score1, score2, 1);
  const marginRatio = Math.abs(score1 - score2) / maxScore;
  const multiplier = Math.round((0.75 + 0.75 * marginRatio) * 100) / 100;
  const delta = Math.max(4, Math.min(60, Math.round(32 * (1 - expectedWin) * multiplier)));
  return { winnerNum, delta, multiplier };
}

export function getVetoSteps(s: PublicRoomState | null | undefined): readonly VetoStepConfig[] {
  return getSeriesFormat(s) === 'BO3' ? BO3_VETO_STEPS : BO5_VETO_STEPS;
}

export function getPickemScoreOptions(
  s: PublicRoomState | null | undefined
): readonly PickemScoreOption[] {
  return PICKEM_SCORE_OPTIONS_BY_FORMAT[getSeriesFormat(s)];
}

export function getDeciderMapNum(s: PublicRoomState | null | undefined): number {
  return getSeriesFormat(s) === 'BO3' ? 3 : 5;
}

export function getWinsToClinch(s: PublicRoomState | null | undefined): number {
  return getSeriesFormat(s) === 'BO3' ? 2 : 3;
}

export const SAFE_AVATAR_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
export const ROOM_ID_RE = /^[A-Z0-9_-]{2,24}$/;
export const INVITE_TOKEN_RE = /^[A-Za-z0-9_-]{12,64}$/;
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

export function isRoomAdmin(
  s: PublicRoomState | null,
  userId: string | null,
  isAdmin = false
): boolean {
  if (isAdmin) return true;
  if (!s || !userId) return false;
  return Boolean(s.adminUserIds?.includes(userId));
}

export function canManageRoom(
  s: PublicRoomState | null,
  userId: string | null,
  isAdmin = false
): boolean {
  if (!s || !userId) return false;
  return Boolean(isRoomAdmin(s, userId, isAdmin) || s.hostUserId === userId);
}

export function computeMyRole(
  s: PublicRoomState | null,
  userId: string | null,
  isAdmin = false
): UserRole {
  if (!s || !userId) return 'spectator';
  if (isRoomAdmin(s, userId, isAdmin)) return 'admin';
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
  teamKey: TeamKey,
  isAdmin = false
): boolean {
  if (!s || !userId) return false;
  const admin = isRoomAdmin(s, userId, isAdmin);
  if (admin) return true;
  if (s.adminControl?.frozen) return false;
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

export interface SeriesMapItem {
  mapNum: number;
  mapId: string;
  isDecider: boolean;
  pick: VetoPick | null;
  decider: VetoDecider | null;
  score: MapScoreRecord | null;
}

export function getSeriesMaps(s: PublicRoomState): SeriesMapItem[] {
  const scoreByMapNum = new Map<number, MapScoreRecord>();
  for (const rec of s.postmatch?.mapScores || []) {
    scoreByMapNum.set(rec.mapNum, rec);
  }

  const list: SeriesMapItem[] = [];
  const sortedPicks = [...(s.veto?.picks || [])].sort((a, b) => a.mapNum - b.mapNum);
  for (const pick of sortedPicks) {
    list.push({
      mapNum: pick.mapNum,
      mapId: pick.mapId,
      isDecider: false,
      pick,
      decider: null,
      score: scoreByMapNum.get(pick.mapNum) || null
    });
  }

  const deciderMapNum = getDeciderMapNum(s);
  if (s.veto?.decider) {
    list.push({
      mapNum: deciderMapNum,
      mapId: s.veto.decider.mapId,
      isDecider: true,
      pick: null,
      decider: s.veto.decider,
      score: scoreByMapNum.get(deciderMapNum) || null
    });
  }

  return list;
}

export interface SeriesMapResultItem extends SeriesMapItem {
  winner: TeamKey | null;
}

export interface SeriesSummary {
  winsA: number;
  winsB: number;
  totalRoundsA: number;
  totalRoundsB: number;
  playedMaps: number;
  seriesWinner: TeamKey | null;
  winningScoreLabel: string | null;
  mapResults: SeriesMapResultItem[];
}

export function computeSeriesSummary(s: PublicRoomState): SeriesSummary {
  const maps = getSeriesMaps(s);
  let winsA = 0;
  let winsB = 0;
  let totalRoundsA = 0;
  let totalRoundsB = 0;
  let playedMaps = 0;

  const mapResults: SeriesMapResultItem[] = maps.map((item) => {
    if (!item.score) {
      return { ...item, winner: null };
    }
    playedMaps += 1;
    totalRoundsA += item.score.scoreA;
    totalRoundsB += item.score.scoreB;

    let winner: TeamKey | null = null;
    if (item.score.scoreA > item.score.scoreB) {
      winsA += 1;
      winner = 'A';
    } else if (item.score.scoreB > item.score.scoreA) {
      winsB += 1;
      winner = 'B';
    }
    return { ...item, winner };
  });

  const winsToClinch = getWinsToClinch(s);
  let seriesWinner: TeamKey | null = null;
  if (winsA >= winsToClinch && winsA > winsB) seriesWinner = 'A';
  else if (winsB >= winsToClinch && winsB > winsA) seriesWinner = 'B';

  const winningScoreLabel = seriesWinner
    ? `${Math.max(winsA, winsB)}-${Math.min(winsA, winsB)}`
    : null;

  return {
    winsA,
    winsB,
    totalRoundsA,
    totalRoundsB,
    playedMaps,
    seriesWinner,
    winningScoreLabel,
    mapResults
  };
}

export function evaluatePickemVote(vote: PickemVote, summary: SeriesSummary): PickemOutcome {
  if (!summary.seriesWinner) return 'PENDING';
  if (vote.winner !== summary.seriesWinner) return 'MISS';
  if (vote.seriesScore && summary.winningScoreLabel && vote.seriesScore === summary.winningScoreLabel) {
    return 'EXACT';
  }
  return 'HIT';
}

export interface PickemStats {
  totalVotes: number;
  teamAVotes: number;
  teamBVotes: number;
  teamAPct: number;
  teamBPct: number;
  spectatorTotal: number;
  spectatorAVotes: number;
  spectatorBVotes: number;
  spectatorAPct: number;
  spectatorBPct: number;
  exactCount: number;
  hitCount: number;
  missCount: number;
}

export function computePickemStats(s: PublicRoomState, summary?: SeriesSummary): PickemStats {
  const votes = s.pickem?.votes || [];
  const resolvedSummary = summary || computeSeriesSummary(s);

  let teamAVotes = 0;
  let teamBVotes = 0;
  let spectatorAVotes = 0;
  let spectatorBVotes = 0;
  let exactCount = 0;
  let hitCount = 0;
  let missCount = 0;

  for (const v of votes) {
    if (v.winner === 'A') {
      teamAVotes += 1;
      if (v.isSpectator) spectatorAVotes += 1;
    } else if (v.winner === 'B') {
      teamBVotes += 1;
      if (v.isSpectator) spectatorBVotes += 1;
    }

    const outcome = evaluatePickemVote(v, resolvedSummary);
    if (outcome === 'EXACT') exactCount += 1;
    else if (outcome === 'HIT') hitCount += 1;
    else if (outcome === 'MISS') missCount += 1;
  }

  const totalVotes = teamAVotes + teamBVotes;
  const spectatorTotal = spectatorAVotes + spectatorBVotes;
  const teamAPct = totalVotes > 0 ? Math.round((teamAVotes / totalVotes) * 100) : 50;
  const teamBPct = totalVotes > 0 ? 100 - teamAPct : 50;
  const spectatorAPct =
    spectatorTotal > 0 ? Math.round((spectatorAVotes / spectatorTotal) * 100) : 50;
  const spectatorBPct = spectatorTotal > 0 ? 100 - spectatorAPct : 50;

  return {
    totalVotes,
    teamAVotes,
    teamBVotes,
    teamAPct,
    teamBPct,
    spectatorTotal,
    spectatorAVotes,
    spectatorBVotes,
    spectatorAPct,
    spectatorBPct,
    exactCount,
    hitCount,
    missCount
  };
}

export interface MvpCandidateTally {
  player: Player;
  team: TeamKey;
  votes: number;
  pct: number;
  voters: MvpVote[];
}

export interface MvpTally {
  totalVotes: number;
  maxVotes: number;
  leaders: MvpCandidateTally[];
  candidates: MvpCandidateTally[];
  byPlayerId: Record<string, MvpCandidateTally>;
}

export function computeMvpTally(s: PublicRoomState): MvpTally {
  const candidates: MvpCandidateTally[] = [];
  const byPlayerId: Record<string, MvpCandidateTally> = {};
  const votersByPlayer = new Map<string, MvpVote[]>();

  const registerTeam = (ids: string[], team: TeamKey) => {
    for (const id of ids) {
      if (byPlayerId[id]) continue;
      const player = getPlayer(s, id);
      if (!player) continue;
      const entry: MvpCandidateTally = {
        player,
        team,
        votes: 0,
        pct: 0,
        voters: []
      };
      byPlayerId[id] = entry;
      candidates.push(entry);
      votersByPlayer.set(id, []);
    }
  };

  registerTeam(s.draft?.teamA || [], 'A');
  registerTeam(s.draft?.teamB || [], 'B');

  let totalVotes = 0;
  for (const vote of s.postmatch?.mvpVotes || []) {
    const bucket = votersByPlayer.get(vote.playerId);
    if (!bucket) continue;
    bucket.push(vote);
    totalVotes += 1;
  }

  let maxVotes = 0;
  for (const entry of candidates) {
    const voters = votersByPlayer.get(entry.player.id) || [];
    entry.voters = voters;
    entry.votes = voters.length;
    entry.pct = totalVotes > 0 ? Math.round((entry.votes / totalVotes) * 100) : 0;
    if (entry.votes > maxVotes) maxVotes = entry.votes;
  }

  const leaders = maxVotes > 0 ? candidates.filter((c) => c.votes === maxVotes) : [];

  return {
    totalVotes,
    maxVotes,
    leaders,
    candidates,
    byPlayerId
  };
}
