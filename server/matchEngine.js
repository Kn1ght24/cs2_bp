const crypto = require('crypto');
const {
  sanitizeText,
  sanitizeColor,
  sanitizeAvatarUrl,
  clampElo
} = require('./security');
const {
  createEmptyAdminControl,
  ensureAdminStructures,
  isRoomAdminUser,
  resolveActorDisplayName,
  appendAuditLog,
  isUserBanned,
  applyAdminAction
} = require('./adminActions');

const ALL_CS2_MAPS = [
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

const VALID_MAP_IDS = new Set(ALL_CS2_MAPS.map((m) => m.id));

const AVATAR_PRESETS = [
  { id: 'gold', color: '#e6b800', label: 'GOLD' },
  { id: 'ct', color: '#4ea1f3', label: 'CT' },
  { id: 't', color: '#e89027', label: 'T' },
  { id: 'emerald', color: '#22c55e', label: 'EMERALD' },
  { id: 'crimson', color: '#f43f5e', label: 'CRIMSON' },
  { id: 'violet', color: '#a855f7', label: 'VIOLET' }
];

const AVATAR_PALETTE = [
  '#e6b800',
  '#4ea1f3',
  '#e89027',
  '#22c55e',
  '#f43f5e',
  '#a855f7',
  '#06b6d4',
  '#eab308',
  '#ef4444',
  '#84cc16'
];

const ROLES = [
  'IGL 指挥',
  'AWP 狙击',
  'ENTRY 突破',
  'LURK 自由人',
  'SUP 辅助',
  'FLEX 全能'
];

const DRAFT_SEQUENCE = ['A', 'B', 'B', 'A', 'A', 'B', 'B', 'A'];

const VALID_PICKEM_SCORES = new Set(['3-0', '3-1', '3-2']);

const BO5_VETO_STEPS = [
  { index: 0, type: 'BAN', team: 'A', label: 'BAN 1' },
  { index: 1, type: 'BAN', team: 'B', label: 'BAN 2' },
  { index: 2, type: 'PICK', team: 'A', mapNum: 1, sidePicker: 'B', label: 'MAP 1' },
  { index: 3, type: 'PICK', team: 'B', mapNum: 2, sidePicker: 'A', label: 'MAP 2' },
  { index: 4, type: 'PICK', team: 'A', mapNum: 3, sidePicker: 'B', label: 'MAP 3' },
  { index: 5, type: 'PICK', team: 'B', mapNum: 4, sidePicker: 'A', label: 'MAP 4' }
];

const DEMO_PLAYERS = [
  { name: 'Kn1ght24', elo: 2480, role: 'IGL 指挥', color: '#e6b800' },
  { name: 'Aether_AWP', elo: 2420, role: 'AWP 狙击', color: '#4ea1f3' },
  { name: 'Kaze_Entry', elo: 2350, role: 'ENTRY 突破', color: '#e89027' },
  { name: 'MirageKing', elo: 2290, role: 'FLEX 全能', color: '#22c55e' },
  { name: 'NikoFanboy', elo: 2240, role: 'ENTRY 突破', color: '#f43f5e' },
  { name: 'SilentLurk', elo: 2180, role: 'LURK 自由人', color: '#a855f7' },
  { name: 'FlashMaster', elo: 2110, role: 'SUP 辅助', color: '#06b6d4' },
  { name: 'Clutch99', elo: 2050, role: 'LURK 自由人', color: '#eab308' },
  { name: 'EcoWarrior', elo: 1980, role: 'SUP 辅助', color: '#ef4444' },
  { name: 'RushB_NoStop', elo: 1920, role: 'FLEX 全能', color: '#84cc16' }
];

function createEmptyDraft() {
  return {
    started: false,
    completed: false,
    stepIndex: 0,
    teamA: [],
    teamB: [],
    history: [],
    timerSec: 30,
    timerRunning: false
  };
}

function createEmptyVeto() {
  return {
    started: false,
    completed: false,
    stepIndex: 0,
    awaitingSide: null,
    bans: [],
    picks: [],
    decider: null,
    history: []
  };
}

function createEmptyPickem() {
  return {
    locked: false,
    spectatorOnly: false,
    votes: Object.create(null)
  };
}

function createEmptyPostmatch() {
  return {
    mapScores: [],
    mvpVotingOpen: true,
    mvpVotes: Object.create(null),
    finishedAt: null
  };
}

function resolveRoomMemberProfile(state, userId) {
  if (typeof userId !== 'string' || !userId) return null;
  const player = state.players.find((p) => p.ownerUserId === userId);
  if (player) {
    return {
      userId,
      name: player.name,
      color: player.color,
      isSpectator: false
    };
  }
  const admin = (state.admins || []).find((a) => a.userId === userId);
  if (admin) {
    return {
      userId,
      name: admin.name,
      color: admin.color,
      isSpectator: true
    };
  }
  const spec = state.spectators.find((s) => s.userId === userId);
  if (spec) {
    return {
      userId,
      name: spec.name,
      color: spec.color,
      isSpectator: true
    };
  }
  if (state.hostUserId === userId) {
    return {
      userId,
      name: 'Host',
      color: AVATAR_PALETTE[0],
      isSpectator: true
    };
  }
  return null;
}

function syncMemberVoteProfiles(state, userId, { name, color, isSpectator }) {
  if (!userId) return;
  if (state.pickem?.votes && Object.hasOwn(state.pickem.votes, userId)) {
    state.pickem.votes[userId].voterName = name;
    state.pickem.votes[userId].voterColor = color;
    if (typeof isSpectator === 'boolean') {
      state.pickem.votes[userId].isSpectator = isSpectator;
    }
  }
  if (state.postmatch?.mvpVotes && Object.hasOwn(state.postmatch.mvpVotes, userId)) {
    state.postmatch.mvpVotes[userId].voterName = name;
    if (typeof isSpectator === 'boolean') {
      state.postmatch.mvpVotes[userId].isSpectator = isSpectator;
    }
  }
}

function getSeriesMapEntry(state, mapNum) {
  if (!Number.isInteger(mapNum) || mapNum < 1 || mapNum > 5) return null;
  if (mapNum <= 4) {
    const pick = state.veto?.picks?.find((p) => p.mapNum === mapNum);
    return pick ? { mapNum, mapId: pick.mapId } : null;
  }
  return state.veto?.decider ? { mapNum: 5, mapId: state.veto.decider.mapId } : null;
}

function parseMapScoreValue(raw) {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw >= 0 && raw <= 99 ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d{1,2}$/.test(trimmed)) return null;
    const num = Number.parseInt(trimmed, 10);
    return num >= 0 && num <= 99 ? num : null;
  }
  return null;
}

function computeSeriesSummary(state) {
  const scoreMap = new Map();
  for (const item of state.postmatch?.mapScores || []) {
    if (item && Number.isInteger(item.mapNum) && getSeriesMapEntry(state, item.mapNum)) {
      scoreMap.set(item.mapNum, item);
    }
  }

  let winsA = 0;
  let winsB = 0;
  let totalRoundsA = 0;
  let totalRoundsB = 0;
  let playedMaps = 0;

  for (let mapNum = 1; mapNum <= 5; mapNum += 1) {
    const rec = scoreMap.get(mapNum);
    if (!rec) continue;
    playedMaps += 1;
    totalRoundsA += rec.scoreA;
    totalRoundsB += rec.scoreB;
    if (rec.scoreA > rec.scoreB) winsA += 1;
    else if (rec.scoreB > rec.scoreA) winsB += 1;
  }

  let seriesWinner = null;
  if (winsA >= 3 && winsA > winsB) seriesWinner = 'A';
  else if (winsB >= 3 && winsB > winsA) seriesWinner = 'B';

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
    winningScoreLabel
  };
}

function computeMvpTally(state) {
  const participantIds = new Set([...(state.draft?.teamA || []), ...(state.draft?.teamB || [])]);
  const counts = Object.create(null);
  for (const pid of participantIds) {
    counts[pid] = 0;
  }

  let totalVotes = 0;
  for (const vote of Object.values(state.postmatch?.mvpVotes || {})) {
    if (vote && participantIds.has(vote.playerId) && getPlayer(state, vote.playerId)) {
      counts[vote.playerId] = (counts[vote.playerId] || 0) + 1;
      totalVotes += 1;
    }
  }

  let maxVotes = 0;
  for (const pid of Object.keys(counts)) {
    if (counts[pid] > maxVotes) maxVotes = counts[pid];
  }
  const leaders = maxVotes > 0 ? Object.keys(counts).filter((pid) => counts[pid] === maxVotes) : [];

  return {
    totalVotes,
    maxVotes,
    leaders,
    counts: { ...counts }
  };
}

function getPlayer(state, id) {
  return state.players.find((p) => p.id === id) || null;
}

function getTeamName(state, side) {
  return side === 'A' ? state.room.teamAName : state.room.teamBName;
}

/**
 * 根据选图方、选边方与所选阵营计算 CT/T 归属，供渲染、公告与 JSON 导出共用。
 */
function resolvePickSides(pick, state) {
  const ctTeamKey = pick.side === 'CT' ? pick.sidePicker : pick.pickedBy;
  const tTeamKey = pick.side === 'T' ? pick.sidePicker : pick.pickedBy;
  return {
    ctTeamKey,
    tTeamKey,
    ctTeamName: getTeamName(state, ctTeamKey),
    tTeamName: getTeamName(state, tTeamKey)
  };
}

function getDraftTurnTeam(state, stepIdx) {
  const base = DRAFT_SEQUENCE[stepIdx];
  if (!base) return null;
  return state.room.firstPickTeam === 'A' ? base : (base === 'A' ? 'B' : 'A');
}

function getVetoTeam(state, logicalTeam) {
  return state.room.firstVetoTeam === 'A' ? logicalTeam : (logicalTeam === 'A' ? 'B' : 'A');
}

function calcAvgElo(state, ids) {
  const valid = ids.map((id) => getPlayer(state, id)).filter(Boolean);
  if (!valid.length) return 0;
  return Math.round(valid.reduce((acc, p) => acc + (Number(p.elo) || 0), 0) / valid.length);
}

function getDraftPool(state) {
  const picked = new Set([...state.draft.teamA, ...state.draft.teamB]);
  return state.players.filter((p) => !picked.has(p.id));
}

function getUserRoleInRoom(state, userId, { isAdmin = false } = {}) {
  if (!userId) return 'spectator';
  if (isAdmin || isRoomAdminUser(state, userId)) return 'admin';
  if (state.hostUserId === userId) return 'host';
  const owned = state.players.find((p) => p.ownerUserId === userId);
  if (owned) {
    if (state.captains.A === owned.id) return 'captainA';
    if (state.captains.B === owned.id) return 'captainB';
    return 'player';
  }
  return 'spectator';
}

function canActAsTeam(state, userId, teamKey, { isAdmin = false } = {}) {
  if (!userId || (teamKey !== 'A' && teamKey !== 'B')) return false;
  const userIsAdmin = Boolean(isAdmin || isRoomAdminUser(state, userId));
  if (userIsAdmin) return true;
  if (state.adminControl?.frozen) return false;
  if (state.hostUserId === userId) return true;
  const capId = state.captains[teamKey];
  if (!capId) return false;
  const cap = getPlayer(state, capId);
  return Boolean(cap && cap.ownerUserId === userId);
}

function syncTeamNameToCaptain(state, side) {
  const capId = state.captains[side];
  const cap = capId ? getPlayer(state, capId) : null;
  const fallback = side === 'A' ? 'TEAM A' : 'TEAM B';
  const nextName = cap ? `TEAM ${cap.name.toUpperCase()}` : fallback;
  if (side === 'A') state.room.teamAName = nextName;
  else state.room.teamBName = nextName;
}

function invalidateMatchProgress(state) {
  state.draft = createEmptyDraft();
  state.veto = createEmptyVeto();
  state.pickem = createEmptyPickem();
  state.postmatch = createEmptyPostmatch();
  if (state.phase !== 'lobby') {
    state.phase = 'lobby';
  }
}

function reconcileCaptains(state) {
  if (state.captains.A && !getPlayer(state, state.captains.A)) {
    state.captains.A = null;
  }
  if (state.captains.B && !getPlayer(state, state.captains.B)) {
    state.captains.B = null;
  }
  if (!state.captains.A) {
    const candidateA = state.players.find((p) => p.id !== state.captains.B) || null;
    state.captains.A = candidateA ? candidateA.id : null;
    syncTeamNameToCaptain(state, 'A');
  }
  if (!state.captains.B) {
    const candidateB = state.players.find((p) => p.id !== state.captains.A) || null;
    state.captains.B = candidateB ? candidateB.id : null;
    syncTeamNameToCaptain(state, 'B');
  }
}

function createRoomState({ roomId, hostUser, isAdmin = false, joinAsReferee = false }) {
  const cleanNick = sanitizeText(hostUser.nickname, 24) || (isAdmin ? 'Referee' : 'Host');
  const color = sanitizeColor(hostUser.avatarColor, AVATAR_PALETTE[0]);
  const avatarUrl = sanitizeAvatarUrl(hostUser.avatarUrl) || '';

  const adminSeat = Boolean(isAdmin && joinAsReferee);
  const admins = isAdmin
    ? [{ userId: hostUser.userId, name: cleanNick, color, avatarUrl }]
    : [];

  const hostPlayer = adminSeat
    ? null
    : {
        id: 'p_1',
        ownerUserId: hostUser.userId,
        name: cleanNick,
        elo: 2200,
        role: ROLES[0],
        color,
        avatarUrl
      };

  const state = {
    version: 1,
    roomId,
    phase: 'lobby',
    hostUserId: hostUser.userId,
    admins,
    adminControl: createEmptyAdminControl(),
    auditLog: [],
    room: {
      title: 'CS2 INHOUSE // GRAND FINAL BO5',
      teamAName: hostPlayer ? `TEAM ${cleanNick.toUpperCase()}` : 'TEAM A',
      teamBName: 'TEAM B',
      firstPickTeam: 'A',
      firstVetoTeam: 'A',
      coinResult: null,
      coinFlippedAt: 0
    },
    players: hostPlayer ? [hostPlayer] : [],
    spectators: [],
    captains: { A: hostPlayer ? hostPlayer.id : null, B: null },
    activeMapIds: ALL_CS2_MAPS.filter((m) => m.activeDefault).map((m) => m.id),
    draft: createEmptyDraft(),
    veto: createEmptyVeto(),
    pickem: createEmptyPickem(),
    postmatch: createEmptyPostmatch(),
    nextPlayerSeq: hostPlayer ? 2 : 1
  };

  if (isAdmin) {
    appendAuditLog(
      state,
      hostUser.userId,
      cleanNick,
      '创建房间',
      adminSeat ? '以独立超级裁判席创建房间（不占参赛席位）' : '以管理员身份创建并入座参赛席'
    );
  }

  return state;
}

function joinOrReconnectUser(
  state,
  {
    userId,
    nickname,
    avatarColor,
    avatarUrl,
    isAdmin = false,
    joinAsReferee = false,
    targetPlayerId = null
  }
) {
  ensureAdminStructures(state);
  const cleanNick = sanitizeText(nickname, 24) || (isAdmin ? 'Referee' : 'Player');
  const color = sanitizeColor(avatarColor, AVATAR_PALETTE[state.players.length % AVATAR_PALETTE.length]);
  const cleanAvatar = sanitizeAvatarUrl(avatarUrl);
  const finalAvatar = cleanAvatar === null ? '' : cleanAvatar;

  if (isAdmin) {
    const existingAdmin = state.admins.find((a) => a.userId === userId);
    if (existingAdmin) {
      existingAdmin.name = cleanNick;
      existingAdmin.color = color;
      if (finalAvatar) existingAdmin.avatarUrl = finalAvatar;
    } else {
      state.admins.push({ userId, name: cleanNick, color, avatarUrl: finalAvatar });
    }
  }

  // 1. 同一用户重连或更新档案
  const owned = state.players.find((p) => p.ownerUserId === userId);
  if (owned) {
    const prevName = owned.name;
    owned.name = cleanNick;
    owned.color = color;
    owned.avatarUrl = finalAvatar;
    if (state.captains.A === owned.id && state.room.teamAName === `TEAM ${prevName.toUpperCase()}`) {
      state.room.teamAName = `TEAM ${cleanNick.toUpperCase()}`;
    }
    if (state.captains.B === owned.id && state.room.teamBName === `TEAM ${prevName.toUpperCase()}`) {
      state.room.teamBName = `TEAM ${cleanNick.toUpperCase()}`;
    }
    state.spectators = state.spectators.filter((s) => s.userId !== userId);
    syncMemberVoteProfiles(state, userId, { name: cleanNick, color, isSpectator: false });
    state.version += 1;
    return {
      role: getUserRoleInRoom(state, userId, { isAdmin }),
      claimedPlayerId: owned.id,
      spectator: false
    };
  }

  // 1.5 管理员选择以独立裁判席空降时，不占用 10 人参赛坑也不归入普通观战席
  if (isAdmin && joinAsReferee) {
    state.spectators = state.spectators.filter((s) => s.userId !== userId);
    syncMemberVoteProfiles(state, userId, { name: cleanNick, color, isSpectator: true });
    appendAuditLog(state, userId, cleanNick, '裁判空降', `${cleanNick} 以独立超级裁判席进入房间`);
    state.version += 1;
    return { role: 'admin', claimedPlayerId: null, spectator: false, referee: true };
  }

  // 2. 定向邀请指定槽位或认领房主预导入/示例列表中尚未绑定真实用户的同名槽位
  const targetedSlot = targetPlayerId
    ? state.players.find((p) => p.id === targetPlayerId && !p.ownerUserId)
    : null;
  const claimable =
    targetedSlot ||
    state.players.find(
      (p) => !p.ownerUserId && p.name.toLowerCase() === cleanNick.toLowerCase()
    );
  if (claimable) {
    claimable.ownerUserId = userId;
    claimable.name = cleanNick;
    claimable.color = color;
    if (finalAvatar) claimable.avatarUrl = finalAvatar;
    state.spectators = state.spectators.filter((s) => s.userId !== userId);
    syncMemberVoteProfiles(state, userId, { name: cleanNick, color, isSpectator: false });
    state.version += 1;
    return {
      role: getUserRoleInRoom(state, userId, { isAdmin }),
      claimedPlayerId: claimable.id,
      spectator: false
    };
  }

  // 3. 大厅未满 10 人且未开选时直接占座
  if (!state.draft.started && state.players.length < 10) {
    const newPlayer = {
      id: `p_${state.nextPlayerSeq++}`,
      ownerUserId: userId,
      name: cleanNick,
      elo: 2000,
      role: ROLES[state.players.length % ROLES.length],
      color,
      avatarUrl: finalAvatar
    };
    state.players.push(newPlayer);
    if (!state.captains.A) {
      state.captains.A = newPlayer.id;
      syncTeamNameToCaptain(state, 'A');
    } else if (!state.captains.B && state.captains.A !== newPlayer.id) {
      state.captains.B = newPlayer.id;
      syncTeamNameToCaptain(state, 'B');
    }
    if (!state.hostUserId) {
      state.hostUserId = userId;
    }
    state.spectators = state.spectators.filter((s) => s.userId !== userId);
    syncMemberVoteProfiles(state, userId, { name: cleanNick, color, isSpectator: false });
    state.version += 1;
    return {
      role: getUserRoleInRoom(state, userId, { isAdmin }),
      claimedPlayerId: newPlayer.id,
      spectator: false
    };
  }

  // 管理员在满员或开赛后即使未勾选裁判席也安全落座裁判席而非普通观战席
  if (isAdmin) {
    state.spectators = state.spectators.filter((s) => s.userId !== userId);
    syncMemberVoteProfiles(state, userId, { name: cleanNick, color, isSpectator: true });
    state.version += 1;
    return { role: 'admin', claimedPlayerId: null, spectator: false, referee: true };
  }

  // 4. 满员或开赛后加入观战席
  const existingSpec = state.spectators.find((s) => s.userId === userId);
  if (existingSpec) {
    existingSpec.name = cleanNick;
    existingSpec.color = color;
    existingSpec.avatarUrl = finalAvatar;
  } else {
    state.spectators.push({ userId, name: cleanNick, color, avatarUrl: finalAvatar });
  }
  syncMemberVoteProfiles(state, userId, { name: cleanNick, color, isSpectator: true });
  state.version += 1;
  return { role: getUserRoleInRoom(state, userId, { isAdmin }), claimedPlayerId: null, spectator: true };
}

function promoteUserToAdmin(state, userId) {
  ensureAdminStructures(state);
  if (!userId) return null;
  const profile = resolveRoomMemberProfile(state, userId);
  const name = profile?.name || 'Admin';
  const color = profile?.color || AVATAR_PALETTE[0];
  const player = state.players.find((p) => p.ownerUserId === userId);
  const spec = state.spectators.find((s) => s.userId === userId);
  const avatarUrl = player?.avatarUrl || spec?.avatarUrl || '';

  const existing = state.admins.find((a) => a.userId === userId);
  if (existing) {
    existing.name = name;
    existing.color = color;
    if (avatarUrl) existing.avatarUrl = avatarUrl;
  } else {
    state.admins.push({ userId, name, color, avatarUrl });
  }
  state.spectators = state.spectators.filter((s) => s.userId !== userId);
  appendAuditLog(state, userId, name, '房内密钥提权', `${name} 通过管理员密钥在房内激活超级裁判权限`);
  state.version += 1;
  return existing || state.admins[state.admins.length - 1];
}

function demoteUserFromAdmin(state, userId) {
  ensureAdminStructures(state);
  if (!userId) return;
  const adminEntry = state.admins.find((a) => a.userId === userId);
  if (!adminEntry) return;
  state.admins = state.admins.filter((a) => a.userId !== userId);

  const ownsPlayer = state.players.some((p) => p.ownerUserId === userId);
  if (!ownsPlayer) {
    const existsSpec = state.spectators.some((s) => s.userId === userId);
    if (!existsSpec) {
      state.spectators.push({
        userId,
        name: adminEntry.name,
        color: adminEntry.color,
        avatarUrl: adminEntry.avatarUrl || ''
      });
    }
  }
  appendAuditLog(state, userId, adminEntry.name, '退出管理员模式', `${adminEntry.name} 已撤销本会话管理员权限`);
  state.version += 1;
}

function leaveUser(state, userId, onlineUserIds = []) {
  ensureAdminStructures(state);
  const onlineSet = new Set(onlineUserIds);
  onlineSet.delete(userId);
  state.admins = state.admins.filter((a) => a.userId !== userId);
  state.spectators = state.spectators.filter((s) => s.userId !== userId);

  const owned = state.players.find((p) => p.ownerUserId === userId);
  if (owned) {
    if (!state.draft.started) {
      state.players = state.players.filter((p) => p.id !== owned.id);
      reconcileCaptains(state);
    } else {
      owned.ownerUserId = null;
    }
  }

  if (state.hostUserId === userId) {
    const nextOnlineAdmin = state.admins.find((a) => onlineSet.has(a.userId));
    const nextOnlinePlayer = state.players.find((p) => p.ownerUserId && onlineSet.has(p.ownerUserId));
    const nextOnlineSpec = state.spectators.find((s) => onlineSet.has(s.userId));
    if (nextOnlineAdmin) {
      state.hostUserId = nextOnlineAdmin.userId;
    } else if (nextOnlinePlayer) {
      state.hostUserId = nextOnlinePlayer.ownerUserId;
    } else if (nextOnlineSpec) {
      state.hostUserId = nextOnlineSpec.userId;
    } else {
      const anyBound = state.players.find((p) => p.ownerUserId);
      state.hostUserId = anyBound ? anyBound.ownerUserId : (state.spectators[0]?.userId || null);
    }
  }

  state.version += 1;
}

function executeDraftPick(state, actorUserId, playerId, { force = false, isAdmin = false } = {}) {
  if (!state.draft.started) return { ok: false, message: '选人尚未开始' };
  if (state.draft.completed) return { ok: false, message: '选人已完成' };

  const actorIsAdmin = Boolean(isAdmin || isRoomAdminUser(state, actorUserId));
  if (!force && !actorIsAdmin && state.adminControl?.frozen) {
    return { ok: false, message: '裁判已冻结比赛流程，请等待恢复后再选人' };
  }

  const turnTeam = getDraftTurnTeam(state, state.draft.stepIndex);
  if (!turnTeam) return { ok: false, message: '选人步数异常' };

  if (!force && !canActAsTeam(state, actorUserId, turnTeam, { isAdmin: actorIsAdmin })) {
    return { ok: false, message: `当前轮到 ${getTeamName(state, turnTeam)} 选人` };
  }

  const target = getDraftPool(state).find((p) => p.id === playerId);
  if (!target) return { ok: false, message: '该玩家不在待选池中' };

  if (turnTeam === 'A') state.draft.teamA.push(playerId);
  else state.draft.teamB.push(playerId);

  state.draft.history.push({ step: state.draft.stepIndex + 1, team: turnTeam, playerId });
  state.draft.stepIndex += 1;
  state.draft.timerSec = 30;

  let notice = null;
  const remaining = getDraftPool(state);
  if (remaining.length === 1 && state.draft.stepIndex === 7) {
    const lastTeam = getDraftTurnTeam(state, 7);
    const lastPlayer = remaining[0];
    if (lastTeam === 'A') state.draft.teamA.push(lastPlayer.id);
    else state.draft.teamB.push(lastPlayer.id);
    state.draft.history.push({ step: 8, team: lastTeam, playerId: lastPlayer.id, auto: true });
    state.draft.stepIndex = 8;
    state.draft.completed = true;
    state.draft.timerRunning = false;
    notice = `阵容锁定 · ${lastPlayer.name} 自动加入 ${getTeamName(state, lastTeam)}`;
  } else if (state.draft.stepIndex >= DRAFT_SEQUENCE.length) {
    state.draft.completed = true;
    state.draft.timerRunning = false;
    notice = '5EPL 选人完成';
  }

  state.version += 1;
  return { ok: true, notice };
}

function startDraftInternal(state) {
  if (state.players.length !== 10) {
    return { ok: false, message: `需正好 10 名玩家（当前 ${state.players.length}/10）` };
  }
  if (!state.captains.A || !state.captains.B || state.captains.A === state.captains.B) {
    return { ok: false, message: '请指定两位不同的队长' };
  }
  if (!getPlayer(state, state.captains.A) || !getPlayer(state, state.captains.B)) {
    return { ok: false, message: '队长名单无效，请重新指定' };
  }
  state.draft = {
    started: true,
    completed: false,
    stepIndex: 0,
    teamA: [state.captains.A],
    teamB: [state.captains.B],
    history: [],
    timerSec: 30,
    timerRunning: false
  };
  state.veto = createEmptyVeto();
  state.pickem = createEmptyPickem();
  state.postmatch = createEmptyPostmatch();
  state.phase = 'draft';
  state.version += 1;
  return { ok: true, notice: '5EPL 队长蛇形选人开始' };
}

function startVetoInternal(state) {
  if (!state.draft.completed) {
    return { ok: false, message: '请先完成 5EPL 队长选人' };
  }
  if (state.activeMapIds.length !== 7) {
    return { ok: false, message: '请先在地图池选择正好 7 张地图' };
  }
  state.veto = {
    ...createEmptyVeto(),
    started: true
  };
  state.postmatch = createEmptyPostmatch();
  state.phase = 'veto';
  state.version += 1;
  return { ok: true, notice: 'Major BO5 地图 BP 开始' };
}

function applyAction(state, actorUserId, type, payload = {}, options = {}) {
  ensureAdminStructures(state);
  const safePayload = payload && typeof payload === 'object' ? payload : {};
  const isAdmin = Boolean(options.isAdmin || isRoomAdminUser(state, actorUserId));
  const isHost = Boolean(options.force || isAdmin || (actorUserId && state.hostUserId === actorUserId));

  if (type.startsWith('admin:')) {
    if (!options.force && !isAdmin) {
      return { ok: false, message: '仅超级管理员可执行该裁判指令' };
    }
    return applyAdminAction(state, actorUserId, type, safePayload, {
      ROLES,
      AVATAR_PALETTE,
      getPlayer,
      getTeamName,
      syncTeamNameToCaptain,
      reconcileCaptains,
      invalidateMatchProgress,
      createEmptyVeto,
      createEmptyPickem,
      createEmptyPostmatch,
      startDraftInternal,
      startVetoInternal,
      syncMemberVoteProfiles,
      getUserRoleInRoom
    });
  }

  switch (type) {
    case 'room:updateMeta': {
      if (!isHost) return { ok: false, message: '仅房主可修改房间与队名设置' };
      if (safePayload.title !== undefined) {
        const cleanTitle = sanitizeText(safePayload.title, 60);
        if (cleanTitle) state.room.title = cleanTitle;
      }
      if (safePayload.teamAName !== undefined) {
        state.room.teamAName = sanitizeText(safePayload.teamAName, 28) || 'TEAM A';
      }
      if (safePayload.teamBName !== undefined) {
        state.room.teamBName = sanitizeText(safePayload.teamBName, 28) || 'TEAM B';
      }
      state.version += 1;
      return { ok: true };
    }

    case 'player:add': {
      if (!isHost) return { ok: false, message: '仅房主可添加玩家' };
      if (state.players.length >= 10) return { ok: false, message: '房间已满 10 人' };
      const name = sanitizeText(safePayload.name, 24);
      if (!name) return { ok: false, message: '玩家 ID 不能为空' };
      const elo = clampElo(safePayload.elo, 2100);
      const role = ROLES.includes(safePayload.role) ? safePayload.role : ROLES[state.players.length % ROLES.length];
      const newPlayer = {
        id: `p_${state.nextPlayerSeq++}`,
        ownerUserId: null,
        name,
        elo,
        role,
        color: AVATAR_PALETTE[state.players.length % AVATAR_PALETTE.length],
        avatarUrl: ''
      };
      state.players.push(newPlayer);
      if (!state.captains.A) {
        state.captains.A = newPlayer.id;
        syncTeamNameToCaptain(state, 'A');
      } else if (!state.captains.B && state.captains.A !== newPlayer.id) {
        state.captains.B = newPlayer.id;
        syncTeamNameToCaptain(state, 'B');
      }
      invalidateMatchProgress(state);
      state.version += 1;
      return { ok: true, notice: `已添加玩家 ${name}` };
    }

    case 'player:edit': {
      const target = getPlayer(state, String(safePayload.playerId || ''));
      if (!target) return { ok: false, message: '未找到目标玩家' };
      const isOwner = Boolean(actorUserId && target.ownerUserId === actorUserId);
      if (!isHost && !isOwner) {
        return { ok: false, message: '仅房主或玩家本人可编辑该槽位' };
      }

      const prevName = target.name;
      if (safePayload.name !== undefined) {
        const nextName = sanitizeText(safePayload.name, 24);
        if (!nextName) return { ok: false, message: '玩家 ID 不能为空' };
        target.name = nextName;
      }
      if (isHost && safePayload.elo !== undefined) {
        target.elo = clampElo(safePayload.elo, target.elo);
      }
      if (safePayload.role !== undefined && ROLES.includes(safePayload.role)) {
        target.role = safePayload.role;
      }

      if (target.name !== prevName) {
        if (state.captains.A === target.id) state.room.teamAName = `TEAM ${target.name.toUpperCase()}`;
        if (state.captains.B === target.id) state.room.teamBName = `TEAM ${target.name.toUpperCase()}`;
        if (target.ownerUserId) {
          syncMemberVoteProfiles(state, target.ownerUserId, {
            name: target.name,
            color: target.color
          });
        }
      }
      state.version += 1;
      return { ok: true };
    }

    case 'player:remove': {
      if (!isHost) return { ok: false, message: '仅房主可移除玩家' };
      const playerId = String(safePayload.playerId || '');
      if (!getPlayer(state, playerId)) return { ok: false, message: '未找到目标玩家' };
      state.players = state.players.filter((p) => p.id !== playerId);
      reconcileCaptains(state);
      invalidateMatchProgress(state);
      state.version += 1;
      return { ok: true };
    }

    case 'player:bulkImport': {
      if (!isHost) return { ok: false, message: '仅房主可批量导入名单' };
      const rawText = String(safePayload.text ?? '');
      const lines = rawText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 10);

      if (lines.length < 2) {
        return { ok: false, message: '至少输入 2 名玩家' };
      }

      // 保留已入房真实玩家绑定与头像，避免批量调分数时把在线用户踢出对应身份
      const prevByName = new Map();
      for (const p of state.players) {
        if (p.ownerUserId) {
          prevByName.set(p.name.toLowerCase(), p);
        }
      }

      const usedOwners = new Set();
      state.players = lines.map((line, idx) => {
        const parts = line.split(/[,，\t]/).map((s) => s.trim());
        const name = sanitizeText(parts[0], 24) || `Player${idx + 1}`;
        const elo = clampElo(parts[1], 2000);
        const roleInput = sanitizeText(parts[2], 20);
        const role = ROLES.includes(roleInput) ? roleInput : ROLES[idx % ROLES.length];
        const prev = prevByName.get(name.toLowerCase());
        const keepOwner = prev && !usedOwners.has(prev.ownerUserId);
        if (keepOwner) usedOwners.add(prev.ownerUserId);

        return {
          id: `imp_${state.nextPlayerSeq++}`,
          ownerUserId: keepOwner ? prev.ownerUserId : null,
          name,
          elo,
          role,
          color: keepOwner ? prev.color : AVATAR_PALETTE[idx % AVATAR_PALETTE.length],
          avatarUrl: keepOwner ? prev.avatarUrl : ''
        };
      });

      state.captains.A = state.players[0].id;
      state.captains.B = state.players[1].id;
      syncTeamNameToCaptain(state, 'A');
      syncTeamNameToCaptain(state, 'B');
      invalidateMatchProgress(state);
      state.version += 1;
      return { ok: true, notice: `已导入 ${state.players.length} 名成员` };
    }

    case 'player:fillDemo': {
      if (!isHost) return { ok: false, message: '仅房主可补全示例阵容' };
      if (state.players.length >= 10) {
        return { ok: false, message: '当前已有 10 名玩家，无需补位' };
      }

      const existingNames = new Set(state.players.map((p) => p.name.toLowerCase()));
      for (const demo of DEMO_PLAYERS) {
        if (state.players.length >= 10) break;
        if (existingNames.has(demo.name.toLowerCase())) continue;
        existingNames.add(demo.name.toLowerCase());
        state.players.push({
          id: `p_${state.nextPlayerSeq++}`,
          ownerUserId: null,
          name: demo.name,
          elo: demo.elo,
          role: demo.role,
          color: demo.color,
          avatarUrl: ''
        });
      }

      // 若极端重名导致仍不足 10 人，使用序号兜底补足
      let fillerIdx = 1;
      while (state.players.length < 10) {
        const name = `Bot_Player${fillerIdx++}`;
        if (existingNames.has(name.toLowerCase())) continue;
        existingNames.add(name.toLowerCase());
        state.players.push({
          id: `p_${state.nextPlayerSeq++}`,
          ownerUserId: null,
          name,
          elo: 2000,
          role: ROLES[state.players.length % ROLES.length],
          color: AVATAR_PALETTE[state.players.length % AVATAR_PALETTE.length],
          avatarUrl: ''
        });
      }

      reconcileCaptains(state);
      invalidateMatchProgress(state);
      state.version += 1;
      return { ok: true, notice: '已补齐 10 人内战名单' };
    }

    case 'captain:set': {
      if (!isHost) return { ok: false, message: '仅房主可指定队长' };
      const slot = safePayload.slot === 'B' ? 'B' : 'A';
      const playerId = String(safePayload.playerId || '');
      if (!getPlayer(state, playerId)) return { ok: false, message: '未找到指定玩家' };

      if (slot === 'A') {
        if (state.captains.B === playerId) {
          state.captains.B = state.captains.A;
        }
        state.captains.A = playerId;
      } else {
        if (state.captains.A === playerId) {
          state.captains.A = state.captains.B;
        }
        state.captains.B = playerId;
      }

      // 修复原版只改一侧队名导致互换后重名的问题：同时同步双队队长名
      syncTeamNameToCaptain(state, 'A');
      syncTeamNameToCaptain(state, 'B');
      invalidateMatchProgress(state);
      state.version += 1;
      return { ok: true };
    }

    case 'order:swap': {
      if (!isHost) return { ok: false, message: '仅房主可调整先手顺序' };
      const target = safePayload.target === 'veto' ? 'veto' : 'pick';
      if (target === 'pick') {
        if (state.draft.started) return { ok: false, message: '选人已开始，无法切换选人先手' };
        state.room.firstPickTeam = state.room.firstPickTeam === 'A' ? 'B' : 'A';
      } else {
        if (state.veto.started) return { ok: false, message: 'BP 已开始，无法切换 BP 先手' };
        state.room.firstVetoTeam = state.room.firstVetoTeam === 'A' ? 'B' : 'A';
      }
      state.version += 1;
      return { ok: true };
    }

    case 'coin:flip': {
      if (!isHost) return { ok: false, message: '仅房主可主持抛硬币' };
      if (state.draft.started || state.veto.started) {
        return { ok: false, message: '选人或 BP 已开始，请先重置对局' };
      }
      const winner = crypto.randomInt(0, 2) === 0 ? 'A' : 'B';
      const other = winner === 'A' ? 'B' : 'A';
      state.room.firstPickTeam = winner;
      state.room.firstVetoTeam = other;
      state.room.coinFlippedAt = Date.now();
      state.room.coinResult = `COIN TOSS: ${getTeamName(state, winner)} 选人先手 · ${getTeamName(state, other)} BP先手`;
      state.version += 1;
      return { ok: true, notice: state.room.coinResult };
    }

    case 'maps:setPool': {
      if (!isHost) return { ok: false, message: '仅房主可调整现役地图池' };
      const rawIds = Array.isArray(safePayload.mapIds) ? safePayload.mapIds : [];
      const uniqueValid = [...new Set(rawIds.filter((id) => VALID_MAP_IDS.has(id)))];
      if (uniqueValid.length !== 7) {
        return { ok: false, message: 'BO5 地图池必须正好包含 7 张有效地图' };
      }
      state.activeMapIds = ALL_CS2_MAPS.filter((m) => uniqueValid.includes(m.id)).map((m) => m.id);
      state.veto = createEmptyVeto();
      state.postmatch = createEmptyPostmatch();
      if (state.phase === 'veto' || state.phase === 'summary') {
        state.phase = state.draft.completed ? 'draft' : 'lobby';
      }
      state.version += 1;
      return { ok: true, notice: '已更新七图池' };
    }

    case 'phase:set': {
      if (!isHost) return { ok: false, message: '仅房主可切换赛事阶段' };
      const targetPhase = String(safePayload.phase || '');
      if (targetPhase === 'lobby') {
        state.draft.timerRunning = false;
        state.phase = 'lobby';
        state.version += 1;
        return { ok: true };
      }
      if (targetPhase === 'draft') {
        if (!state.draft.started) return startDraftInternal(state);
        state.phase = 'draft';
        state.version += 1;
        return { ok: true };
      }
      if (targetPhase === 'veto') {
        state.draft.timerRunning = false;
        if (!state.veto.started) return startVetoInternal(state);
        state.phase = 'veto';
        state.version += 1;
        return { ok: true };
      }
      if (targetPhase === 'summary') {
        if (!state.veto.completed) return { ok: false, message: '请先完成 BO5 地图 BP' };
        state.draft.timerRunning = false;
        state.phase = 'summary';
        state.version += 1;
        return { ok: true };
      }
      return { ok: false, message: '无效的目标阶段' };
    }

    case 'draft:start': {
      if (!isHost) return { ok: false, message: '仅房主可开启 5EPL 选人' };
      return startDraftInternal(state);
    }

    case 'draft:pick': {
      return executeDraftPick(state, actorUserId, String(safePayload.playerId || ''), {
        ...options,
        isAdmin
      });
    }

    case 'draft:undo': {
      if (!isHost) return { ok: false, message: '仅房主可撤销选人' };
      if (!state.draft.history.length) return { ok: false, message: '当前没有可撤销的选人步骤' };
      state.draft.timerRunning = false;
      const last = state.draft.history.pop();
      if (last.team === 'A') state.draft.teamA.pop();
      else state.draft.teamB.pop();
      state.draft.stepIndex = Math.max(0, state.draft.stepIndex - 1);

      if (last.auto && state.draft.history.length) {
        const prev = state.draft.history.pop();
        if (prev.team === 'A') state.draft.teamA.pop();
        else state.draft.teamB.pop();
        state.draft.stepIndex = Math.max(0, state.draft.stepIndex - 1);
      }

      state.draft.completed = false;
      state.draft.timerSec = 30;
      state.veto = createEmptyVeto();
      state.pickem = createEmptyPickem();
      state.postmatch = createEmptyPostmatch();
      if (state.phase !== 'draft') state.phase = 'draft';
      if (isAdmin && !options.force) {
        appendAuditLog(
          state,
          actorUserId,
          resolveActorDisplayName(state, actorUserId),
          '撤销选人',
          `撤销至选人第 #${state.draft.stepIndex + 1} 手`
        );
      }
      state.version += 1;
      return { ok: true };
    }

    case 'draft:autoComplete': {
      if (!isHost) return { ok: false, message: '仅房主可执行自动补齐选人' };
      if (!state.draft.started) {
        const started = startDraftInternal(state);
        if (!started.ok) return started;
      }
      while (!state.draft.completed) {
        const pool = getDraftPool(state).sort((a, b) => b.elo - a.elo);
        if (!pool.length) break;
        const stepRes = executeDraftPick(state, actorUserId, pool[0].id, { force: true });
        if (!stepRes.ok) break;
      }
      state.draft.timerRunning = false;
      if (isAdmin && !options.force) {
        appendAuditLog(
          state,
          actorUserId,
          resolveActorDisplayName(state, actorUserId),
          '自动补齐选人',
          '由管理员一键按 ELO 自动补齐剩余 5EPL 选人'
        );
      }
      state.version += 1;
      return { ok: true, notice: '已完成自动蛇形选人' };
    }

    case 'veto:start': {
      if (!isHost) return { ok: false, message: '仅房主可开启 BO5 BP' };
      return startVetoInternal(state);
    }

    case 'veto:map': {
      if (!state.veto.started) return { ok: false, message: 'BO5 BP 尚未开始' };
      if (state.veto.completed) return { ok: false, message: 'BO5 BP 已完成' };
      if (!options.force && !isAdmin && state.adminControl?.frozen) {
        return { ok: false, message: '裁判已冻结比赛流程，请等待恢复后再进行地图 BP' };
      }
      if (state.veto.awaitingSide) {
        return { ok: false, message: `请先为 MAP ${state.veto.awaitingSide.mapNum} 选择 CT / T` };
      }

      const mapId = String(safePayload.mapId || '');
      if (!state.activeMapIds.includes(mapId)) {
        return { ok: false, message: '该地图不在本局七图池中' };
      }
      const alreadyUsed =
        state.veto.bans.some((b) => b.mapId === mapId) ||
        state.veto.picks.some((p) => p.mapId === mapId);
      if (alreadyUsed) return { ok: false, message: '该地图已被 Ban 或 Pick' };

      const step = BO5_VETO_STEPS[state.veto.stepIndex];
      if (!step) return { ok: false, message: 'BP 步骤异常' };
      const actingTeam = getVetoTeam(state, step.team);
      if (!options.force && !canActAsTeam(state, actorUserId, actingTeam, { isAdmin })) {
        return { ok: false, message: `当前轮到 ${getTeamName(state, actingTeam)} ${step.type}` };
      }

      if (step.type === 'BAN') {
        state.veto.bans.push({ mapId, by: actingTeam, stepNum: state.veto.stepIndex + 1 });
        state.veto.history.push({ type: 'BAN', mapId, by: actingTeam });
        state.veto.stepIndex += 1;
      } else {
        state.veto.awaitingSide = {
          mapId,
          mapNum: step.mapNum,
          pickedBy: actingTeam,
          sidePicker: getVetoTeam(state, step.sidePicker)
        };
      }
      state.version += 1;
      return { ok: true };
    }

    case 'veto:side': {
      const pending = state.veto.awaitingSide;
      if (!pending) return { ok: false, message: '当前无需选边' };
      if (!options.force && !isAdmin && state.adminControl?.frozen) {
        return { ok: false, message: '裁判已冻结比赛流程，请等待恢复后再选边' };
      }
      const chosenSide = safePayload.side === 'T' ? 'T' : (safePayload.side === 'CT' ? 'CT' : '');
      if (!chosenSide) return { ok: false, message: '请选择 CT 或 T 阵营' };

      if (!options.force && !canActAsTeam(state, actorUserId, pending.sidePicker, { isAdmin })) {
        return { ok: false, message: `当前轮到 ${getTeamName(state, pending.sidePicker)} 选边` };
      }

      const record = {
        mapId: pending.mapId,
        mapNum: pending.mapNum,
        pickedBy: pending.pickedBy,
        sidePicker: pending.sidePicker,
        side: chosenSide
      };
      state.veto.picks.push(record);
      state.veto.history.push({ type: 'PICK', ...record });
      state.veto.awaitingSide = null;
      state.veto.stepIndex += 1;

      let notice = null;
      if (state.veto.stepIndex >= BO5_VETO_STEPS.length) {
        const used = new Set([
          ...state.veto.bans.map((b) => b.mapId),
          ...state.veto.picks.map((p) => p.mapId)
        ]);
        const deciderId = state.activeMapIds.find((id) => !used.has(id));
        if (deciderId) {
          state.veto.decider = { mapId: deciderId, sideMode: 'KNIFE' };
          state.veto.completed = true;
          const dm = ALL_CS2_MAPS.find((m) => m.id === deciderId);
          notice = `BO5 BP LOCKED · DECIDER: ${dm ? dm.name : deciderId}`;
        }
      }

      state.version += 1;
      return { ok: true, notice };
    }

    case 'veto:deciderSide': {
      if (!isHost) return { ok: false, message: '仅房主可修改图 5 决胜选边规则' };
      if (!state.veto.decider) return { ok: false, message: '尚未产生 Decider 地图' };
      const mode = String(safePayload.mode || '');
      if (!['KNIFE', 'A_CT', 'A_T'].includes(mode)) {
        return { ok: false, message: '无效的 Decider 选边模式' };
      }
      state.veto.decider.sideMode = mode;
      state.version += 1;
      return { ok: true };
    }

    case 'veto:undo': {
      if (!isHost) return { ok: false, message: '仅房主可撤销 BP 步骤' };
      if (state.veto.awaitingSide) {
        state.veto.awaitingSide = null;
        if (isAdmin && !options.force) {
          appendAuditLog(state, actorUserId, resolveActorDisplayName(state, actorUserId), '撤销 BP 选边', '取消当前待选边状态');
        }
        state.version += 1;
        return { ok: true };
      }
      if (!state.veto.history.length) return { ok: false, message: '当前没有可撤销的 BP 步骤' };
      if (state.veto.decider) {
        state.veto.decider = null;
        state.veto.completed = false;
      }
      const last = state.veto.history.pop();
      if (last.type === 'BAN') state.veto.bans.pop();
      else if (last.type === 'PICK') state.veto.picks.pop();
      state.veto.stepIndex = Math.max(0, state.veto.stepIndex - 1);
      state.postmatch = createEmptyPostmatch();
      if (state.phase === 'summary') state.phase = 'veto';
      if (isAdmin && !options.force) {
        appendAuditLog(
          state,
          actorUserId,
          resolveActorDisplayName(state, actorUserId),
          '撤销 BP',
          `撤销至 BP 第 #${state.veto.stepIndex + 1} 步`
        );
      }
      state.version += 1;
      return { ok: true };
    }

    case 'pickem:vote': {
      if (!state.draft.completed) {
        return { ok: false, message: '请等待 5EPL 选人完成后参与竞猜' };
      }
      if (state.pickem.locked) {
        return { ok: false, message: "Pick'Em 竞猜已封盘锁定" };
      }
      const profile = resolveRoomMemberProfile(state, actorUserId);
      if (!profile) {
        return { ok: false, message: '仅房间成员可参与竞猜' };
      }
      if (state.pickem.spectatorOnly && !profile.isSpectator) {
        return { ok: false, message: "当前仅限观战席参与 Pick'Em 竞猜" };
      }

      const winner = safePayload.winner === 'A' ? 'A' : (safePayload.winner === 'B' ? 'B' : '');
      if (!winner) {
        return { ok: false, message: '请选择支持的获胜队伍' };
      }

      const rawScore = safePayload.seriesScore;
      let seriesScore = null;
      if (rawScore !== null && rawScore !== undefined && rawScore !== '') {
        const scoreStr = String(rawScore).trim();
        if (!VALID_PICKEM_SCORES.has(scoreStr)) {
          return { ok: false, message: '无效的 BO5 预测比分（仅支持 3-0 / 3-1 / 3-2）' };
        }
        seriesScore = scoreStr;
      }

      state.pickem.votes[profile.userId] = {
        userId: profile.userId,
        voterName: profile.name,
        voterColor: profile.color,
        isSpectator: profile.isSpectator,
        winner,
        seriesScore,
        updatedAt: Date.now()
      };
      state.version += 1;
      return { ok: true };
    }

    case 'pickem:toggleLock': {
      if (!isHost) return { ok: false, message: "仅房主可锁定或开放 Pick'Em 竞猜" };
      const nextLocked = typeof safePayload.locked === 'boolean' ? safePayload.locked : !state.pickem.locked;
      state.pickem.locked = nextLocked;
      state.version += 1;
      return {
        ok: true,
        notice: nextLocked ? "Pick'Em 竞猜已封盘锁定" : "Pick'Em 竞猜已重新开放"
      };
    }

    case 'pickem:setMode': {
      if (!isHost) return { ok: false, message: "仅房主可切换 Pick'Em 参与范围" };
      state.pickem.spectatorOnly = Boolean(safePayload.spectatorOnly);
      state.version += 1;
      return {
        ok: true,
        notice: state.pickem.spectatorOnly
          ? "Pick'Em 已切换为仅观战席竞猜模式"
          : "Pick'Em 已切换为全房可参与模式"
      };
    }

    case 'postmatch:setMapScore': {
      if (!isHost) return { ok: false, message: '仅房主可录入赛后地图比分' };
      if (!state.veto.completed) {
        return { ok: false, message: '请先完成 BO5 地图 BP 再录入比分' };
      }

      const mapNum = Number(safePayload.mapNum);
      const mapEntry = Number.isInteger(mapNum) ? getSeriesMapEntry(state, mapNum) : null;
      if (!mapEntry) {
        return { ok: false, message: '无效的地图场次编号' };
      }

      const rawA = safePayload.scoreA;
      const rawB = safePayload.scoreB;
      const isEmptyA = rawA === null || rawA === undefined || String(rawA).trim() === '';
      const isEmptyB = rawB === null || rawB === undefined || String(rawB).trim() === '';

      if (isEmptyA && isEmptyB) {
        state.postmatch.mapScores = state.postmatch.mapScores.filter((m) => m.mapNum !== mapNum);
      } else {
        if (isEmptyA || isEmptyB) {
          return { ok: false, message: '请同时填写双方回合比分，或清空两侧以移除记录' };
        }
        const scoreA = parseMapScoreValue(rawA);
        const scoreB = parseMapScoreValue(rawB);
        if (scoreA === null || scoreB === null) {
          return { ok: false, message: '回合比分需为 0~99 的整数' };
        }

        const nextScores = state.postmatch.mapScores.filter((m) => m.mapNum !== mapNum);
        nextScores.push({
          mapNum,
          mapId: mapEntry.mapId,
          scoreA,
          scoreB
        });
        nextScores.sort((a, b) => a.mapNum - b.mapNum);
        state.postmatch.mapScores = nextScores;
      }

      const summary = computeSeriesSummary(state);
      let notice = null;
      if (summary.seriesWinner) {
        if (state.postmatch.finishedAt === null) {
          state.postmatch.finishedAt = Date.now();
        }
        if (!state.pickem.locked) {
          state.pickem.locked = true;
        }
        notice = `BO5 赛果已确认 · ${getTeamName(state, summary.seriesWinner)} (${summary.winsA}:${summary.winsB}) 获胜`;
      } else {
        state.postmatch.finishedAt = null;
      }

      state.version += 1;
      return { ok: true, notice };
    }

    case 'postmatch:clearScores': {
      if (!isHost) return { ok: false, message: '仅房主可清空赛后单图比分' };
      state.postmatch.mapScores = [];
      state.postmatch.finishedAt = null;
      state.version += 1;
      return { ok: true, notice: '已清空赛后单图比分' };
    }

    case 'postmatch:voteMvp': {
      if (!state.veto.completed) {
        return { ok: false, message: '请先完成 BP 进入对阵总览后再投 MVP' };
      }
      if (!state.postmatch.mvpVotingOpen) {
        return { ok: false, message: 'MVP 投票已锁定结束' };
      }
      const profile = resolveRoomMemberProfile(state, actorUserId);
      if (!profile) {
        return { ok: false, message: '仅房间成员可参与 MVP 投票' };
      }

      const playerId = String(safePayload.playerId || '');
      const participantIds = new Set([...state.draft.teamA, ...state.draft.teamB]);
      if (!participantIds.has(playerId) || !getPlayer(state, playerId)) {
        return { ok: false, message: '只能投票给本场参战队员' };
      }

      state.postmatch.mvpVotes[profile.userId] = {
        voterUserId: profile.userId,
        voterName: profile.name,
        isSpectator: profile.isSpectator,
        playerId,
        updatedAt: Date.now()
      };
      state.version += 1;
      return { ok: true };
    }

    case 'postmatch:toggleMvpVoting': {
      if (!isHost) return { ok: false, message: '仅房主可锁定或开放 MVP 投票' };
      const nextOpen =
        typeof safePayload.open === 'boolean' ? safePayload.open : !state.postmatch.mvpVotingOpen;
      state.postmatch.mvpVotingOpen = nextOpen;
      state.version += 1;
      return {
        ok: true,
        notice: nextOpen ? 'MVP 投票已重新开放' : 'MVP 投票已锁定封存'
      };
    }

    case 'match:reset': {
      if (!isHost) return { ok: false, message: '仅房主可重置整局对阵' };
      invalidateMatchProgress(state);
      state.room.coinResult = null;
      state.room.coinFlippedAt = 0;
      if (isAdmin && !options.force) {
        appendAuditLog(
          state,
          actorUserId,
          resolveActorDisplayName(state, actorUserId),
          '重置整局对阵',
          '清空选人、BP、Pick\'Em 与赛后战报并退回大厅'
        );
      }
      state.version += 1;
      return { ok: true, notice: '对局已重置，可开始新一轮配置', sideEffects: { stopTimer: true } };
    }

    default:
      return { ok: false, message: '不支持的操作指令' };
  }
}

function getPublicState(state, onlineUserIds = []) {
  ensureAdminStructures(state);
  const onlineSet = new Set(onlineUserIds);
  return {
    version: state.version,
    roomId: state.roomId,
    phase: state.phase,
    hostUserId: state.hostUserId,
    admins: state.admins.map((a) => ({
      userId: a.userId,
      online: onlineSet.has(a.userId),
      name: a.name,
      color: a.color,
      avatarUrl: a.avatarUrl || ''
    })),
    adminUserIds: state.admins.map((a) => a.userId),
    adminControl: {
      frozen: Boolean(state.adminControl.frozen),
      frozenReason: state.adminControl.frozenReason || '',
      roomLocked: Boolean(state.adminControl.roomLocked),
      refereeBanner: state.adminControl.refereeBanner || '',
      bannedUsers: state.adminControl.bannedUsers.map((b) => ({
        id: b.id,
        userId: b.userId,
        name: b.name,
        reason: b.reason || '',
        bannedAt: b.bannedAt
      }))
    },
    auditLog: state.auditLog.map((entry) => ({ ...entry })),
    room: { ...state.room },
    players: state.players.map((p) => ({
      id: p.id,
      ownerUserId: p.ownerUserId,
      online: Boolean(p.ownerUserId && onlineSet.has(p.ownerUserId)),
      name: p.name,
      elo: p.elo,
      role: p.role,
      color: p.color,
      avatarUrl: p.avatarUrl
    })),
    spectators: state.spectators.map((s) => ({
      userId: s.userId,
      online: onlineSet.has(s.userId),
      name: s.name,
      color: s.color,
      avatarUrl: s.avatarUrl || ''
    })),
    onlineCount: onlineSet.size,
    spectatorCount: state.spectators.length,
    captains: { ...state.captains },
    activeMapIds: [...state.activeMapIds],
    draft: {
      ...state.draft,
      teamA: [...state.draft.teamA],
      teamB: [...state.draft.teamB],
      history: state.draft.history.map((h) => ({ ...h }))
    },
    veto: {
      ...state.veto,
      awaitingSide: state.veto.awaitingSide ? { ...state.veto.awaitingSide } : null,
      bans: state.veto.bans.map((b) => ({ ...b })),
      picks: state.veto.picks.map((p) => ({ ...p })),
      decider: state.veto.decider ? { ...state.veto.decider } : null,
      history: state.veto.history.map((h) => ({ ...h }))
    },
    pickem: {
      locked: Boolean(state.pickem?.locked),
      spectatorOnly: Boolean(state.pickem?.spectatorOnly),
      votes: Object.values(state.pickem?.votes || {})
        .map((v) => ({ ...v }))
        .sort((a, b) => b.updatedAt - a.updatedAt)
    },
    postmatch: {
      mapScores: (state.postmatch?.mapScores || [])
        .map((m) => ({ ...m }))
        .sort((a, b) => a.mapNum - b.mapNum),
      mvpVotingOpen: Boolean(state.postmatch?.mvpVotingOpen),
      mvpVotes: Object.values(state.postmatch?.mvpVotes || {})
        .map((v) => ({ ...v }))
        .sort((a, b) => b.updatedAt - a.updatedAt),
      finishedAt: state.postmatch?.finishedAt ?? null
    }
  };
}

module.exports = {
  ALL_CS2_MAPS,
  AVATAR_PRESETS,
  AVATAR_PALETTE,
  ROLES,
  DRAFT_SEQUENCE,
  VALID_PICKEM_SCORES,
  BO5_VETO_STEPS,
  DEMO_PLAYERS,
  resolvePickSides,
  getDraftTurnTeam,
  getVetoTeam,
  calcAvgElo,
  getDraftPool,
  getUserRoleInRoom,
  canActAsTeam,
  computeSeriesSummary,
  computeMvpTally,
  createRoomState,
  joinOrReconnectUser,
  promoteUserToAdmin,
  demoteUserFromAdmin,
  leaveUser,
  isUserBanned,
  appendAuditLog,
  resolveActorDisplayName,
  invalidateMatchProgress,
  applyAction,
  getPublicState
};
