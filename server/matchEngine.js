const crypto = require('crypto');
const {
  sanitizeText,
  sanitizeColor,
  sanitizeAvatarUrl,
  clampElo
} = require('./security');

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

function getUserRoleInRoom(state, userId) {
  if (!userId) return 'spectator';
  if (state.hostUserId === userId) return 'host';
  const owned = state.players.find((p) => p.ownerUserId === userId);
  if (owned) {
    if (state.captains.A === owned.id) return 'captainA';
    if (state.captains.B === owned.id) return 'captainB';
    return 'player';
  }
  return 'spectator';
}

function canActAsTeam(state, userId, teamKey) {
  if (!userId || (teamKey !== 'A' && teamKey !== 'B')) return false;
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

function createRoomState({ roomId, hostUser }) {
  const cleanNick = sanitizeText(hostUser.nickname, 24) || 'Host';
  const color = sanitizeColor(hostUser.avatarColor, AVATAR_PALETTE[0]);
  const avatarUrl = sanitizeAvatarUrl(hostUser.avatarUrl) || '';

  const hostPlayer = {
    id: 'p_1',
    ownerUserId: hostUser.userId,
    name: cleanNick,
    elo: 2200,
    role: ROLES[0],
    color,
    avatarUrl
  };

  return {
    version: 1,
    roomId,
    phase: 'lobby',
    hostUserId: hostUser.userId,
    room: {
      title: 'CS2 INHOUSE // GRAND FINAL BO5',
      teamAName: `TEAM ${cleanNick.toUpperCase()}`,
      teamBName: 'TEAM B',
      firstPickTeam: 'A',
      firstVetoTeam: 'A',
      coinResult: null,
      coinFlippedAt: 0
    },
    players: [hostPlayer],
    spectators: [],
    captains: { A: hostPlayer.id, B: null },
    activeMapIds: ALL_CS2_MAPS.filter((m) => m.activeDefault).map((m) => m.id),
    draft: createEmptyDraft(),
    veto: createEmptyVeto(),
    nextPlayerSeq: 2
  };
}

function joinOrReconnectUser(state, { userId, nickname, avatarColor, avatarUrl }) {
  const cleanNick = sanitizeText(nickname, 24) || 'Player';
  const color = sanitizeColor(avatarColor, AVATAR_PALETTE[state.players.length % AVATAR_PALETTE.length]);
  const cleanAvatar = sanitizeAvatarUrl(avatarUrl);
  const finalAvatar = cleanAvatar === null ? '' : cleanAvatar;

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
    state.version += 1;
    return { role: getUserRoleInRoom(state, userId), claimedPlayerId: owned.id, spectator: false };
  }

  // 2. 认领房主预导入/示例列表中尚未绑定真实用户的同名槽位
  const claimable = state.players.find(
    (p) => !p.ownerUserId && p.name.toLowerCase() === cleanNick.toLowerCase()
  );
  if (claimable) {
    claimable.ownerUserId = userId;
    claimable.name = cleanNick;
    claimable.color = color;
    if (finalAvatar) claimable.avatarUrl = finalAvatar;
    state.spectators = state.spectators.filter((s) => s.userId !== userId);
    state.version += 1;
    return { role: getUserRoleInRoom(state, userId), claimedPlayerId: claimable.id, spectator: false };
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
    state.version += 1;
    return { role: getUserRoleInRoom(state, userId), claimedPlayerId: newPlayer.id, spectator: false };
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
  state.version += 1;
  return { role: getUserRoleInRoom(state, userId), claimedPlayerId: null, spectator: true };
}

function leaveUser(state, userId, onlineUserIds = []) {
  const onlineSet = new Set(onlineUserIds);
  onlineSet.delete(userId);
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
    const nextOnlinePlayer = state.players.find((p) => p.ownerUserId && onlineSet.has(p.ownerUserId));
    const nextOnlineSpec = state.spectators.find((s) => onlineSet.has(s.userId));
    if (nextOnlinePlayer) {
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

function executeDraftPick(state, actorUserId, playerId, { force = false } = {}) {
  if (!state.draft.started) return { ok: false, message: '选人尚未开始' };
  if (state.draft.completed) return { ok: false, message: '选人已完成' };

  const turnTeam = getDraftTurnTeam(state, state.draft.stepIndex);
  if (!turnTeam) return { ok: false, message: '选人步数异常' };

  if (!force && !canActAsTeam(state, actorUserId, turnTeam)) {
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
  state.phase = 'veto';
  state.version += 1;
  return { ok: true, notice: 'Major BO5 地图 BP 开始' };
}

function applyAction(state, actorUserId, type, payload = {}, options = {}) {
  const safePayload = payload && typeof payload === 'object' ? payload : {};
  const isHost = Boolean(options.force || (actorUserId && state.hostUserId === actorUserId));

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
      return executeDraftPick(state, actorUserId, String(safePayload.playerId || ''), options);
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
      if (state.phase !== 'draft') state.phase = 'draft';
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
      if (!options.force && !canActAsTeam(state, actorUserId, actingTeam)) {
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
      const chosenSide = safePayload.side === 'T' ? 'T' : (safePayload.side === 'CT' ? 'CT' : '');
      if (!chosenSide) return { ok: false, message: '请选择 CT 或 T 阵营' };

      if (!options.force && !canActAsTeam(state, actorUserId, pending.sidePicker)) {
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
      if (state.phase === 'summary') state.phase = 'veto';
      state.version += 1;
      return { ok: true };
    }

    case 'match:reset': {
      if (!isHost) return { ok: false, message: '仅房主可重置整局对阵' };
      invalidateMatchProgress(state);
      state.room.coinResult = null;
      state.room.coinFlippedAt = 0;
      state.version += 1;
      return { ok: true, notice: '对局已重置，可开始新一轮配置' };
    }

    default:
      return { ok: false, message: '不支持的操作指令' };
  }
}

function getPublicState(state, onlineUserIds = []) {
  const onlineSet = new Set(onlineUserIds);
  return {
    version: state.version,
    roomId: state.roomId,
    phase: state.phase,
    hostUserId: state.hostUserId,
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
      color: s.color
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
    }
  };
}

module.exports = {
  ALL_CS2_MAPS,
  AVATAR_PRESETS,
  AVATAR_PALETTE,
  ROLES,
  DRAFT_SEQUENCE,
  BO5_VETO_STEPS,
  DEMO_PLAYERS,
  resolvePickSides,
  getDraftTurnTeam,
  getVetoTeam,
  calcAvgElo,
  getDraftPool,
  getUserRoleInRoom,
  canActAsTeam,
  createRoomState,
  joinOrReconnectUser,
  leaveUser,
  invalidateMatchProgress,
  applyAction,
  getPublicState
};
