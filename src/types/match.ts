export type Phase = 'lobby' | 'draft' | 'veto' | 'duel' | 'summary';
export type NavPhase = 'login' | Phase;
export type UserRole = 'admin' | 'host' | 'captainA' | 'captainB' | 'player' | 'spectator';
export type TeamKey = 'A' | 'B';
export type SideChoice = 'CT' | 'T';
export type DeciderSideMode = 'KNIFE' | 'A_CT' | 'A_T';
export type SeriesFormat = 'BO3' | 'BO5' | '1V1';
export type TimerScope = 'draft' | 'veto';

export interface AdminProfile {
  userId: string;
  online: boolean;
  name: string;
  color: string;
  avatarUrl?: string;
}

export interface BannedUser {
  id: string;
  userId: string | null;
  name: string;
  reason: string;
  bannedAt: number;
}

export interface AdminControlState {
  frozen: boolean;
  frozenReason: string;
  roomLocked: boolean;
  refereeBanner: string;
  bannedUsers: BannedUser[];
}

export interface AuditLogItem {
  id: string;
  ts: number;
  actorUserId: string | null;
  actorName: string;
  action: string;
  detail: string;
}

export interface GlobalRoomSummary {
  roomId: string;
  title: string;
  seriesFormat?: SeriesFormat;
  phase: Phase;
  playerCount: number;
  maxPlayers?: number;
  onlineCount: number;
  spectatorCount: number;
  adminCount: number;
  roomLocked: boolean;
  frozen: boolean;
  createdAt: number;
  lastActiveAt: number;
}

export interface RoomMeta {
  title: string;
  seriesFormat: SeriesFormat;
  teamAName: string;
  teamBName: string;
  firstPickTeam: TeamKey;
  firstVetoTeam: TeamKey;
  coinResult: string | null;
  coinFlippedAt: number;
  readyCheckAt: number;
}

export interface Player {
  id: string;
  ownerUserId: string | null;
  online: boolean;
  name: string;
  elo: number;
  role: string;
  color: string;
  avatarUrl: string;
  ready: boolean;
}

export interface Spectator {
  userId: string;
  online: boolean;
  name: string;
  color: string;
  avatarUrl?: string;
  elo?: number;
  role?: string;
}

export type PickemScoreOption = '2-0' | '2-1' | '3-0' | '3-1' | '3-2';
export type PickemOutcome = 'PENDING' | 'EXACT' | 'HIT' | 'MISS';

export interface PickemVote {
  userId: string;
  voterName: string;
  voterColor: string;
  isSpectator: boolean;
  winner: TeamKey;
  seriesScore: PickemScoreOption | null;
  updatedAt: number;
}

export interface PickemState {
  locked: boolean;
  spectatorOnly: boolean;
  votes: PickemVote[];
}

export interface MapScoreRecord {
  mapNum: number;
  mapId: string;
  scoreA: number;
  scoreB: number;
}

export interface MvpVote {
  voterUserId: string;
  voterName: string;
  isSpectator: boolean;
  playerId: string;
  updatedAt: number;
}

export interface PostmatchState {
  mapScores: MapScoreRecord[];
  mvpVotingOpen: boolean;
  mvpVotes: MvpVote[];
  finishedAt: number | null;
}

export interface DraftHistoryItem {
  step: number;
  team: TeamKey;
  playerId: string;
  auto?: boolean;
}

export interface DraftState {
  started: boolean;
  completed: boolean;
  stepIndex: number;
  teamA: string[];
  teamB: string[];
  history: DraftHistoryItem[];
  timerSec: number;
  timerRunning: boolean;
}

export interface VetoAwaitingSide {
  mapId: string;
  mapNum: number;
  pickedBy: TeamKey;
  sidePicker: TeamKey;
}

export interface VetoBan {
  mapId: string;
  by: TeamKey;
  stepNum: number;
}

export interface VetoPick {
  mapId: string;
  mapNum: number;
  pickedBy: TeamKey;
  sidePicker: TeamKey;
  side: SideChoice;
}

export interface VetoDecider {
  mapId: string;
  sideMode: DeciderSideMode;
}

export type VetoHistoryItem =
  | { type: 'BAN'; mapId: string; by: TeamKey }
  | ({ type: 'PICK' } & VetoPick);

export interface VetoState {
  started: boolean;
  completed: boolean;
  stepIndex: number;
  awaitingSide: VetoAwaitingSide | null;
  bans: VetoBan[];
  picks: VetoPick[];
  decider: VetoDecider | null;
  history: VetoHistoryItem[];
  timerSec: number;
  timerRunning: boolean;
}

export type DuelSeedingMode = 'elo' | 'random';
export type DuelMatchStatus = 'queued' | 'live' | 'pending_confirm' | 'completed' | 'bye';
export type DuelPoolTone = 'high' | 'neutral' | 'low' | 'mixed';

export interface DuelRecordSnapshot {
  wins: number;
  losses: number;
}

export interface DuelConfig {
  ruleNote: string;
  totalRounds: number;
  autoRounds: boolean;
  seedingMode: DuelSeedingMode;
  allowPlayerReport: boolean;
  stageCount: number;
  startRating: number;
}

export interface DuelParticipant {
  playerId: string;
  ownerUserId: string | null;
  online: boolean;
  name: string;
  color: string;
  avatarUrl: string;
  seedElo: number;
  seedRank: number;
  startRating: number;
  withdrawn: boolean;
  withdrawnRound: number | null;
}

export interface DuelPendingReport {
  score1: number;
  score2: number;
  reportedByPlayerId: string;
  reportedByName: string;
  reportedAt: number;
}

export interface DuelBet {
  userId: string;
  voterName: string;
  voterColor: string;
  isSpectator: boolean;
  pickPlayerId: string;
  updatedAt: number;
}

export interface DuelMatch {
  id: string;
  round: number;
  orderInRound: number;
  stage: number | null;
  status: DuelMatchStatus;
  p1Id: string;
  p2Id: string | null;
  score1: number | null;
  score2: number | null;
  winnerId: string | null;
  forfeit: boolean;
  forfeitReason: string;
  pendingReport: DuelPendingReport | null;
  p1RecordBefore: DuelRecordSnapshot | null;
  p2RecordBefore: DuelRecordSnapshot | null;
  poolKey: string;
  crossPool: boolean;
  poolTone: DuelPoolTone;
  p1RatingBefore: number | null;
  p2RatingBefore: number | null;
  ratingDelta: number;
  marginMultiplier: number | null;
  completedSeq: number | null;
  startedAt: number | null;
  completedAt: number | null;
  bets: DuelBet[];
}

export interface DuelStanding {
  rank: number;
  playerId: string;
  name: string;
  color: string;
  avatarUrl: string;
  ownerUserId: string | null;
  online: boolean;
  seedElo: number;
  seedRank: number;
  startRating: number;
  rating: number;
  ratingDelta: number;
  wins: number;
  losses: number;
  byes: number;
  played: number;
  roundsFor: number;
  roundsAgainst: number;
  roundDiff: number;
  buchholz: number;
  currentStreak: number;
  maxWinStreak: number;
  withdrawn: boolean;
  withdrawnRound: number | null;
}

export interface DuelAward {
  id: string;
  title: string;
  subtitle: string;
  playerId: string;
  playerName: string;
  playerColor: string;
  metric: string;
}

export interface DuelPickemLeader {
  userId: string;
  voterName: string;
  voterColor: string;
  isSpectator: boolean;
  totalBets: number;
  settledBets: number;
  hits: number;
  misses: number;
  accuracyPct: number;
}

export interface DuelStageSlot {
  stage: number;
  matchId: string | null;
}

export interface DuelSwissBucket {
  key: string;
  label: string;
  tone: DuelPoolTone;
  crossPool: boolean;
  matchIds: string[];
}

export interface DuelSwissRoundPool {
  round: number;
  buckets: DuelSwissBucket[];
}

export interface DuelCurrentPoolBucket {
  key: string;
  wins: number;
  losses: number;
  tone: DuelPoolTone;
  playerIds: string[];
}

export interface DuelSwissPools {
  rounds: DuelSwissRoundPool[];
  currentBuckets: DuelCurrentPoolBucket[];
}

export interface DuelState {
  started: boolean;
  completed: boolean;
  startedAt: number | null;
  finishedAt: number | null;
  config: DuelConfig;
  currentRound: number;
  currentRoundDone: boolean;
  canNextRound: boolean;
  lastActivityAt: number;
  stages: DuelStageSlot[];
  swissPools: DuelSwissPools;
  participants: DuelParticipant[];
  matches: DuelMatch[];
  standings: DuelStanding[];
  awards: DuelAward[];
  pickemLeaderboard: DuelPickemLeader[];
}

export interface PublicRoomState {
  version: number;
  roomId: string;
  phase: Phase;
  hostUserId: string | null;
  admins: AdminProfile[];
  adminUserIds: string[];
  adminControl: AdminControlState;
  auditLog: AuditLogItem[];
  room: RoomMeta;
  players: Player[];
  spectators: Spectator[];
  onlineCount: number;
  spectatorCount: number;
  maxPlayers?: number;
  maxSpectators?: number;
  captains: {
    A: string | null;
    B: string | null;
  };
  activeMapIds: string[];
  draft: DraftState;
  veto: VetoState;
  pickem: PickemState;
  postmatch: PostmatchState;
  duel: DuelState;
}

export interface MeResponse {
  ok: boolean;
  csrfToken: string;
  authenticated: boolean;
  isAdmin: boolean;
  adminEnabled: boolean;
  userId: string | null;
  roomId: string | null;
  role: UserRole | null;
  state: PublicRoomState | null;
}

export interface EnterRoomPayload {
  roomId: string;
  password: string;
  nickname: string;
  avatarColor: string;
  avatarUrl: string;
  elo?: number;
  role?: string;
  adminKey?: string;
  joinAsReferee?: boolean;
  inviteToken?: string;
}

export interface EnterRoomResponse {
  ok: boolean;
  created: boolean;
  isAdmin: boolean;
  userId: string;
  roomId: string;
  role: UserRole;
  state: PublicRoomState;
}

export interface AdminAuthResponse {
  ok: boolean;
  isAdmin: boolean;
  role: UserRole | null;
  state: PublicRoomState | null;
}

export interface GlobalRoomsResponse {
  ok: boolean;
  rooms: GlobalRoomSummary[];
}

export interface CreateInviteResponse {
  ok: boolean;
  token: string;
  expiresAt: number;
  maxUses: number;
  targetPlayerId: string | null;
}

export interface ActionAck {
  ok: boolean;
  message?: string;
  stateVersion?: number;
}

export type ToastType = 'info' | 'success' | 'warn' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
}

export type ModalState =
  | {
      kind: 'confirm';
      title: string;
      message: string;
      confirmLabel?: string;
      danger?: boolean;
      onConfirm: () => void | Promise<void>;
    }
  | {
      kind: 'player';
      player: Player | null;
    }
  | {
      kind: 'bulkImport';
    }
  | {
      kind: 'mapPool';
    }
  | {
      kind: 'adminAuth';
    }
  | {
      kind: 'auditLog';
    }
  | {
      kind: 'globalRooms';
    }
  | null;
