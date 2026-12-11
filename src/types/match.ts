export type Phase = 'lobby' | 'draft' | 'veto' | 'summary';
export type NavPhase = 'login' | Phase;
export type UserRole = 'admin' | 'host' | 'captainA' | 'captainB' | 'player' | 'spectator';
export type TeamKey = 'A' | 'B';
export type SideChoice = 'CT' | 'T';
export type DeciderSideMode = 'KNIFE' | 'A_CT' | 'A_T';
export type SeriesFormat = 'BO3' | 'BO5';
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
  phase: Phase;
  playerCount: number;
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
