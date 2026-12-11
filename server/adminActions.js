const crypto = require('crypto');
const { sanitizeText, sanitizeColor, sanitizeAvatarUrl, clampElo } = require('./security');

const MAX_AUDIT_LOG = 100;

function createEmptyAdminControl() {
  return {
    frozen: false,
    frozenReason: '',
    roomLocked: false,
    refereeBanner: '',
    bannedUsers: []
  };
}

function ensureAdminStructures(state) {
  if (!Array.isArray(state.admins)) state.admins = [];
  if (!state.adminControl || typeof state.adminControl !== 'object') {
    state.adminControl = createEmptyAdminControl();
  }
  if (!Array.isArray(state.adminControl.bannedUsers)) {
    state.adminControl.bannedUsers = [];
  }
  if (!Array.isArray(state.auditLog)) {
    state.auditLog = [];
  }
}

function isRoomAdminUser(state, userId) {
  if (!userId || !Array.isArray(state.admins)) return false;
  return state.admins.some((a) => a.userId === userId);
}

function resolveActorDisplayName(state, actorUserId) {
  if (!actorUserId) return 'Admin';
  const admin = (state.admins || []).find((a) => a.userId === actorUserId);
  if (admin?.name) return admin.name;
  const player = (state.players || []).find((p) => p.ownerUserId === actorUserId);
  if (player?.name) return player.name;
  const spec = (state.spectators || []).find((s) => s.userId === actorUserId);
  if (spec?.name) return spec.name;
  return 'Admin';
}

function appendAuditLog(state, actorUserId, actorName, action, detail) {
  ensureAdminStructures(state);
  const entry = {
    id: `log_${crypto.randomBytes(4).toString('hex')}`,
    ts: Date.now(),
    actorUserId: actorUserId || null,
    actorName: sanitizeText(actorName, 24) || 'Admin',
    action: sanitizeText(action, 48),
    detail: sanitizeText(detail, 180)
  };
  state.auditLog.unshift(entry);
  if (state.auditLog.length > MAX_AUDIT_LOG) {
    state.auditLog.length = MAX_AUDIT_LOG;
  }
  return entry;
}

function isUserBanned(state, userId, nickname) {
  const list = state.adminControl?.bannedUsers || [];
  if (!list.length) return false;
  const cleanLower = typeof nickname === 'string' ? nickname.trim().toLowerCase() : '';
  return list.some(
    (item) =>
      (userId && item.userId && item.userId === userId) ||
      (cleanLower && item.nameLower && item.nameLower === cleanLower)
  );
}

function upsertSpectatorRecord(state, { userId, name, color, avatarUrl, elo, role }) {
  if (!userId) return;
  const cleanName = sanitizeText(name, 24) || 'Spectator';
  const cleanColor = sanitizeColor(color, '#a855f7');
  const cleanAvatar = sanitizeAvatarUrl(avatarUrl) || '';
  const hasElo = elo !== undefined && elo !== null && String(elo).trim() !== '';
  const cleanElo = hasElo ? clampElo(elo, 2000) : null;
  const cleanRole = typeof role === 'string' && role.trim() ? role.trim() : null;
  const existing = state.spectators.find((s) => s.userId === userId);
  if (existing) {
    existing.name = cleanName;
    existing.color = cleanColor;
    if (cleanAvatar) existing.avatarUrl = cleanAvatar;
    if (cleanElo !== null) existing.elo = cleanElo;
    if (cleanRole) existing.role = cleanRole;
  } else {
    state.spectators.push({
      userId,
      name: cleanName,
      color: cleanColor,
      avatarUrl: cleanAvatar,
      elo: cleanElo ?? 2000,
      role: cleanRole || 'IGL 指挥'
    });
  }
}

function syncPostmatchMapIds(state, getSeriesConfig) {
  if (!state.postmatch || !Array.isArray(state.postmatch.mapScores)) return;
  const cfg = getSeriesConfig(state);
  for (const scoreRec of state.postmatch.mapScores) {
    if (scoreRec.mapNum <= cfg.pickCount) {
      const p = state.veto.picks.find((item) => item.mapNum === scoreRec.mapNum);
      if (p) scoreRec.mapId = p.mapId;
    } else if (scoreRec.mapNum === cfg.deciderMapNum && state.veto.decider) {
      scoreRec.mapId = state.veto.decider.mapId;
    }
  }
}

function applyAdminAction(state, actorUserId, type, safePayload, helpers) {
  ensureAdminStructures(state);

  const {
    ROLES,
    AVATAR_PALETTE,
    MAX_PLAYERS = 10,
    MAX_SPECTATORS = 6,
    getMaxPlayers = () => MAX_PLAYERS,
    isMatchStarted = (s) => Boolean(s?.draft?.started),
    syncAutoDuelRounds = () => {},
    syncDuelParticipantProfiles = () => {},
    getPlayer,
    getTeamName,
    getSeriesConfig,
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
  } = helpers;

  const maxPlayers = getMaxPlayers(state);
  const matchStarted = isMatchStarted(state);
  const actorName = resolveActorDisplayName(state, actorUserId);

  switch (type) {
    case 'admin:toggleSeat': {
      const adminProfile = state.admins.find((a) => a.userId === actorUserId);
      if (!adminProfile) {
        return { ok: false, message: '未找到当前管理员会话档案' };
      }

      const owned = state.players.find((p) => p.ownerUserId === actorUserId);
      if (owned) {
        if (!matchStarted) {
          state.players = state.players.filter((p) => p.id !== owned.id);
          reconcileCaptains(state);
          syncAutoDuelRounds(state);
        } else {
          owned.ownerUserId = null;
          syncDuelParticipantProfiles(state);
        }
        syncMemberVoteProfiles(state, actorUserId, {
          name: adminProfile.name,
          color: adminProfile.color,
          isSpectator: true
        });
        appendAuditLog(state, actorUserId, actorName, '退回裁判席', `${actorName} 退出参赛坑位，仅保留裁判席`);
        state.version += 1;
        return { ok: true, notice: `已退回独立裁判席（不占 ${maxPlayers} 人参赛名额）` };
      }

      // 下场参战：优先认领指定槽位或同名未绑定槽位
      const requestedId = safePayload.playerId ? String(safePayload.playerId) : '';
      let targetSlot = requestedId
        ? state.players.find((p) => p.id === requestedId && !p.ownerUserId)
        : null;

      if (!targetSlot) {
        targetSlot = state.players.find(
          (p) => !p.ownerUserId && p.name.toLowerCase() === adminProfile.name.toLowerCase()
        );
      }

      if (targetSlot) {
        targetSlot.ownerUserId = actorUserId;
        targetSlot.name = adminProfile.name;
        targetSlot.color = adminProfile.color;
        if (adminProfile.avatarUrl) targetSlot.avatarUrl = adminProfile.avatarUrl;
        state.spectators = state.spectators.filter((s) => s.userId !== actorUserId);
        syncMemberVoteProfiles(state, actorUserId, {
          name: targetSlot.name,
          color: targetSlot.color,
          isSpectator: false
        });
        syncDuelParticipantProfiles(state);
        appendAuditLog(state, actorUserId, actorName, '下场参战', `${actorName} 认领参赛席位 ${targetSlot.name}`);
        state.version += 1;
        return { ok: true, notice: `已下场参战（绑定席位 ${targetSlot.name}）` };
      }

      if (matchStarted) {
        return { ok: false, message: '比赛已开始，请先解绑空位或在成员列表使用替补入场' };
      }
      if (state.players.length >= maxPlayers) {
        return { ok: false, message: `参赛席已满 ${maxPlayers} 人，请先移出一名成员后再下场参战` };
      }

      const newPlayer = {
        id: `p_${state.nextPlayerSeq++}`,
        ownerUserId: actorUserId,
        name: adminProfile.name,
        elo: clampElo(adminProfile.elo, 2200),
        role: ROLES.includes(adminProfile.role)
          ? adminProfile.role
          : ROLES[state.players.length % ROLES.length],
        color: adminProfile.color,
        avatarUrl: adminProfile.avatarUrl || '',
        ready: false
      };
      state.players.push(newPlayer);
      if (!state.captains.A) {
        state.captains.A = newPlayer.id;
        syncTeamNameToCaptain(state, 'A');
      } else if (!state.captains.B && state.captains.A !== newPlayer.id) {
        state.captains.B = newPlayer.id;
        syncTeamNameToCaptain(state, 'B');
      }
      state.spectators = state.spectators.filter((s) => s.userId !== actorUserId);
      syncAutoDuelRounds(state);
      syncMemberVoteProfiles(state, actorUserId, {
        name: newPlayer.name,
        color: newPlayer.color,
        isSpectator: false
      });
      appendAuditLog(state, actorUserId, actorName, '拉入参赛席', `将管理员 ${actorName} 加入 ${maxPlayers} 人参赛席位`);
      state.version += 1;
      return { ok: true, notice: '已进入参赛席位' };
    }

    case 'admin:kickMember': {
      const targetType = safePayload.targetType === 'spectator' ? 'spectator' : 'player';
      const targetId = String(safePayload.targetId || '');
      const shouldBan = Boolean(safePayload.ban);
      const reason = sanitizeText(safePayload.reason, 80);

      let kickedUserId = null;
      let targetName = '';

      if (targetType === 'spectator') {
        const spec = state.spectators.find((s) => s.userId === targetId);
        if (!spec) return { ok: false, message: '未找到目标观战成员' };
        if (isRoomAdminUser(state, spec.userId)) {
          return { ok: false, message: '不能移出管理员成员' };
        }
        kickedUserId = spec.userId;
        targetName = spec.name;
        state.spectators = state.spectators.filter((s) => s.userId !== targetId);
      } else {
        const player = getPlayer(state, targetId);
        if (!player) return { ok: false, message: '未找到目标玩家槽位' };
        if (player.ownerUserId && isRoomAdminUser(state, player.ownerUserId)) {
          return { ok: false, message: '不能将管理员移出房间' };
        }
        kickedUserId = player.ownerUserId || null;
        targetName = player.name;

        if (!matchStarted) {
          state.players = state.players.filter((p) => p.id !== player.id);
          reconcileCaptains(state);
          invalidateMatchProgress(state);
        } else {
          // 选人/单挑已开始时保留选手卡片与进度，仅解绑原账号并强断其连接，等待热替补
          player.ownerUserId = null;
          syncDuelParticipantProfiles(state);
        }
      }

      if (kickedUserId && state.hostUserId === kickedUserId) {
        const nextAdmin = state.admins.find((a) => a.userId !== kickedUserId);
        const nextPlayer = state.players.find((p) => p.ownerUserId && p.ownerUserId !== kickedUserId);
        state.hostUserId = nextAdmin?.userId || nextPlayer?.ownerUserId || actorUserId || null;
      }

      if (shouldBan && targetName) {
        const nameLower = targetName.toLowerCase();
        const duplicate = state.adminControl.bannedUsers.some(
          (b) => (kickedUserId && b.userId === kickedUserId) || b.nameLower === nameLower
        );
        if (!duplicate) {
          state.adminControl.bannedUsers.push({
            id: `ban_${crypto.randomBytes(4).toString('hex')}`,
            userId: kickedUserId,
            name: targetName,
            nameLower,
            reason,
            bannedAt: Date.now()
          });
        }
      }

      appendAuditLog(
        state,
        actorUserId,
        actorName,
        shouldBan ? '踢出并拉黑' : '强制踢出',
        `${shouldBan ? '封禁并移出' : '移出'} ${targetName}${reason ? `（原因：${reason}）` : ''}`
      );
      state.version += 1;

      return {
        ok: true,
        notice: `${shouldBan ? '已踢出并拉黑' : '已移出'} ${targetName}`,
        sideEffects: kickedUserId
          ? {
              kickUserId: kickedUserId,
              kickReason: reason || (shouldBan ? '你已被管理员移出并禁止加入本房间' : '你已被管理员移出当前房间'),
              banned: shouldBan
            }
          : undefined
      };
    }

    case 'admin:unbanMember': {
      const banId = String(safePayload.banId || '');
      const target = state.adminControl.bannedUsers.find((b) => b.id === banId);
      if (!target) return { ok: false, message: '未找到对应的黑名单记录' };
      state.adminControl.bannedUsers = state.adminControl.bannedUsers.filter((b) => b.id !== banId);
      appendAuditLog(state, actorUserId, actorName, '解除黑名单', `解除对 ${target.name} 的进房封禁`);
      state.version += 1;
      return { ok: true, notice: `已解除对 ${target.name} 的封禁` };
    }

    case 'admin:moveToPlayer': {
      const targetUserId = String(safePayload.userId || '');
      const spec = state.spectators.find((s) => s.userId === targetUserId);
      if (!spec) return { ok: false, message: '未找到目标观战成员' };
      if (matchStarted) {
        return { ok: false, message: '比赛已开始，请使用“赛中热替补”替换场上成员' };
      }
      if (state.players.length >= maxPlayers) {
        return { ok: false, message: `参赛席位已满 ${maxPlayers} 人` };
      }

      state.spectators = state.spectators.filter((s) => s.userId !== targetUserId);
      const newPlayer = {
        id: `p_${state.nextPlayerSeq++}`,
        ownerUserId: spec.userId,
        name: spec.name,
        elo: clampElo(spec.elo, 2000),
        role: ROLES.includes(spec.role) ? spec.role : ROLES[state.players.length % ROLES.length],
        color: spec.color || AVATAR_PALETTE[state.players.length % AVATAR_PALETTE.length],
        avatarUrl: spec.avatarUrl || '',
        ready: false
      };
      state.players.push(newPlayer);
      if (!state.captains.A) {
        state.captains.A = newPlayer.id;
        syncTeamNameToCaptain(state, 'A');
      } else if (!state.captains.B && state.captains.A !== newPlayer.id) {
        state.captains.B = newPlayer.id;
        syncTeamNameToCaptain(state, 'B');
      }
      syncAutoDuelRounds(state);
      syncMemberVoteProfiles(state, spec.userId, {
        name: newPlayer.name,
        color: newPlayer.color,
        isSpectator: false
      });
      appendAuditLog(state, actorUserId, actorName, '拉入参赛席', `将观战成员 ${spec.name} 调入参赛席`);
      state.version += 1;
      return { ok: true, notice: `已将 ${spec.name} 调入参赛席` };
    }

    case 'admin:moveToSpectator': {
      const playerId = String(safePayload.playerId || '');
      const target = getPlayer(state, playerId);
      if (!target) return { ok: false, message: '未找到目标玩家槽位' };
      if (!target.ownerUserId) {
        return { ok: false, message: '该槽位尚未绑定在线用户，可直接移除或等待认领' };
      }
      const targetUid = target.ownerUserId;
      const targetName = target.name;
      const alreadySpec = state.spectators.some((s) => s.userId === targetUid);
      if (!isRoomAdminUser(state, targetUid) && !alreadySpec && state.spectators.length >= MAX_SPECTATORS) {
        return { ok: false, message: `观众席已满（上限 ${MAX_SPECTATORS} 人）` };
      }

      if (!isRoomAdminUser(state, targetUid)) {
        upsertSpectatorRecord(state, {
          userId: targetUid,
          name: target.name,
          color: target.color,
          avatarUrl: target.avatarUrl,
          elo: target.elo,
          role: target.role
        });
        syncMemberVoteProfiles(state, targetUid, {
          name: target.name,
          color: target.color,
          isSpectator: true
        });
      }

      if (!matchStarted && !safePayload.keepSlot) {
        state.players = state.players.filter((p) => p.id !== target.id);
        reconcileCaptains(state);
        syncAutoDuelRounds(state);
      } else {
        target.ownerUserId = null;
        syncDuelParticipantProfiles(state);
      }

      appendAuditLog(state, actorUserId, actorName, '移入观战席', `将 ${targetName} 移入观战席`);
      state.version += 1;
      return { ok: true, notice: `已将 ${targetName} 移入观战席` };
    }

    case 'admin:unbindPlayer': {
      const playerId = String(safePayload.playerId || '');
      const target = getPlayer(state, playerId);
      if (!target) return { ok: false, message: '未找到目标玩家槽位' };
      if (!target.ownerUserId) return { ok: false, message: '该槽位当前未绑定账号' };

      const prevUid = target.ownerUserId;
      target.ownerUserId = null;
      if (
        !isRoomAdminUser(state, prevUid) &&
        (state.spectators.some((s) => s.userId === prevUid) || state.spectators.length < MAX_SPECTATORS)
      ) {
        upsertSpectatorRecord(state, {
          userId: prevUid,
          name: target.name,
          color: target.color,
          avatarUrl: target.avatarUrl,
          elo: target.elo,
          role: target.role
        });
        syncMemberVoteProfiles(state, prevUid, {
          name: target.name,
          color: target.color,
          isSpectator: true
        });
      }
      appendAuditLog(state, actorUserId, actorName, '解绑玩家槽位', `解绑席位 ${target.name}（${target.id}）的在线认领`);
      syncDuelParticipantProfiles(state);
      state.version += 1;
      return { ok: true, notice: `已解绑 ${target.name} 的账号绑定` };
    }

    case 'admin:substitutePlayer': {
      const playerId = String(safePayload.playerId || '');
      const spectatorUserId = String(safePayload.spectatorUserId || '');
      const target = getPlayer(state, playerId);
      if (!target) return { ok: false, message: '未找到目标参赛槽位' };
      const spec = state.spectators.find((s) => s.userId === spectatorUserId);
      if (!spec) return { ok: false, message: '未找到目标观战替补成员' };

      const oldOwnerId = target.ownerUserId;
      const oldName = target.name;
      const oldColor = target.color;
      const oldAvatar = target.avatarUrl;
      const oldElo = target.elo;
      const oldRole = target.role;

      state.spectators = state.spectators.filter((s) => s.userId !== spectatorUserId);

      if (oldOwnerId && oldOwnerId !== spectatorUserId && !isRoomAdminUser(state, oldOwnerId)) {
        upsertSpectatorRecord(state, {
          userId: oldOwnerId,
          name: oldName,
          color: oldColor,
          avatarUrl: oldAvatar,
          elo: oldElo,
          role: oldRole
        });
        syncMemberVoteProfiles(state, oldOwnerId, {
          name: oldName,
          color: oldColor,
          isSpectator: true
        });
      }

      target.ownerUserId = spec.userId;
      target.name = spec.name;
      target.color = spec.color || target.color;
      target.avatarUrl = spec.avatarUrl || '';

      if (state.captains.A === target.id && state.room.teamAName === `TEAM ${oldName.toUpperCase()}`) {
        state.room.teamAName = `TEAM ${target.name.toUpperCase()}`;
      }
      if (state.captains.B === target.id && state.room.teamBName === `TEAM ${oldName.toUpperCase()}`) {
        state.room.teamBName = `TEAM ${target.name.toUpperCase()}`;
      }

      syncMemberVoteProfiles(state, spec.userId, {
        name: target.name,
        color: target.color,
        isSpectator: false
      });
      syncDuelParticipantProfiles(state);

      appendAuditLog(
        state,
        actorUserId,
        actorName,
        '赛中热替补',
        `使用观战替补 ${spec.name} 原地顶替 ${oldName}（保留赛事进度）`
      );
      state.version += 1;
      return { ok: true, notice: `已完成热替补：${spec.name} 顶替 ${oldName}` };
    }

    case 'admin:transferHost': {
      const targetUserId = String(safePayload.targetUserId || '');
      if (!targetUserId) return { ok: false, message: '请指定目标成员' };
      const role = getUserRoleInRoom(state, targetUserId);
      const existsInRoom =
        isRoomAdminUser(state, targetUserId) ||
        state.players.some((p) => p.ownerUserId === targetUserId) ||
        state.spectators.some((s) => s.userId === targetUserId);
      if (!existsInRoom && role === 'spectator') {
        return { ok: false, message: '目标用户不在当前房间内' };
      }

      state.hostUserId = targetUserId;
      const targetName = resolveActorDisplayName(state, targetUserId);
      appendAuditLog(state, actorUserId, actorName, '移交/接管房主', `将房主权移交给 ${targetName}`);
      state.version += 1;
      return { ok: true, notice: `已将房主权限授予 ${targetName}` };
    }

    case 'admin:toggleRoomLock': {
      const nextLocked =
        typeof safePayload.locked === 'boolean' ? safePayload.locked : !state.adminControl.roomLocked;
      state.adminControl.roomLocked = nextLocked;
      appendAuditLog(
        state,
        actorUserId,
        actorName,
        nextLocked ? '锁定房间' : '解锁房间',
        nextLocked ? '开启房间准入锁，拒绝陌生新成员加入' : '解除房间准入锁，允许凭密码正常加入'
      );
      state.version += 1;
      return { ok: true, notice: nextLocked ? '房间已锁定（禁止新成员进入）' : '房间准入锁已解除' };
    }

    case 'admin:setCaptain': {
      const slot = safePayload.slot === 'B' ? 'B' : 'A';
      const playerId = String(safePayload.playerId || '');
      const target = getPlayer(state, playerId);
      if (!target) return { ok: false, message: '未找到指定玩家' };

      if (!state.draft.started) {
        if (slot === 'A') {
          if (state.captains.B === playerId) state.captains.B = state.captains.A;
          state.captains.A = playerId;
        } else {
          if (state.captains.A === playerId) state.captains.A = state.captains.B;
          state.captains.B = playerId;
        }
        syncTeamNameToCaptain(state, 'A');
        syncTeamNameToCaptain(state, 'B');
        appendAuditLog(state, actorUserId, actorName, '指定队长', `指定 ${target.name} 为 TEAM ${slot} 队长`);
        state.version += 1;
        return { ok: true, notice: `已指定 ${target.name} 为队长 ${slot}` };
      }

      // 赛中热移交队长袖标：保持选人与 BP 进度不重置
      const teamArr = slot === 'A' ? state.draft.teamA : state.draft.teamB;
      const idx = teamArr.indexOf(playerId);
      if (idx === -1) {
        return { ok: false, message: `选人已开始，仅可将 TEAM ${slot} 现役队员设为该队队长` };
      }
      if (idx > 0) {
        const prevCapId = teamArr[0];
        teamArr[0] = playerId;
        teamArr[idx] = prevCapId;
      }
      state.captains[slot] = playerId;
      syncTeamNameToCaptain(state, slot);
      appendAuditLog(
        state,
        actorUserId,
        actorName,
        '赛中热移交队长',
        `将 TEAM ${slot} 队长袖标热移交给 ${target.name}（保留比赛进度）`
      );
      state.version += 1;
      return { ok: true, notice: `已将 TEAM ${slot} 队长热移交给 ${target.name}` };
    }

    case 'admin:forceOrder': {
      const changes = [];
      if (safePayload.firstPickTeam === 'A' || safePayload.firstPickTeam === 'B') {
        if (state.draft.started && !safePayload.forceReset) {
          return { ok: false, message: '选人已开始，需先重置选人或勾选强行重置后再改选人先手' };
        }
        if (state.draft.started && safePayload.forceReset) {
          invalidateMatchProgress(state);
        }
        state.room.firstPickTeam = safePayload.firstPickTeam;
        changes.push(`选人先手=${getTeamName(state, safePayload.firstPickTeam)}`);
      }
      if (safePayload.firstVetoTeam === 'A' || safePayload.firstVetoTeam === 'B') {
        if (state.veto.started && !safePayload.forceReset) {
          return { ok: false, message: 'BP 已开始，需先重置 BP 再修改 BP 先手' };
        }
        if (state.veto.started && safePayload.forceReset) {
          state.veto = createEmptyVeto();
          state.postmatch = createEmptyPostmatch();
          if (state.phase === 'veto' || state.phase === 'summary') {
            state.phase = state.draft.completed ? 'draft' : 'lobby';
          }
        }
        state.room.firstVetoTeam = safePayload.firstVetoTeam;
        changes.push(`BP先手=${getTeamName(state, safePayload.firstVetoTeam)}`);
      }
      if (safePayload.reflipCoin) {
        if (state.draft.started || state.veto.started) {
          return { ok: false, message: '比赛流程已开始，请先重置对应阶段再重抛硬币' };
        }
        const winner = crypto.randomInt(0, 2) === 0 ? 'A' : 'B';
        const other = winner === 'A' ? 'B' : 'A';
        state.room.firstPickTeam = winner;
        state.room.firstVetoTeam = other;
        state.room.coinFlippedAt = Date.now();
        state.room.coinResult = `ADMIN COIN TOSS: ${getTeamName(state, winner)} 选人先手 · ${getTeamName(state, other)} BP先手`;
        changes.push('裁判重抛硬币');
      }
      if (!changes.length) {
        return { ok: false, message: '未提供有效的先手调整参数' };
      }
      appendAuditLog(state, actorUserId, actorName, '裁决先手顺序', changes.join('；'));
      state.version += 1;
      return { ok: true, notice: `已更新先手裁决（${changes.join('，')}）` };
    }

    case 'admin:toggleFreeze': {
      const nextFrozen =
        typeof safePayload.frozen === 'boolean' ? safePayload.frozen : !state.adminControl.frozen;
      const reason = nextFrozen ? sanitizeText(safePayload.reason, 80) : '';
      state.adminControl.frozen = nextFrozen;
      state.adminControl.frozenReason = reason;
      if (nextFrozen) {
        state.draft.timerRunning = false;
        state.veto.timerRunning = false;
      }
      appendAuditLog(
        state,
        actorUserId,
        actorName,
        nextFrozen ? '战术冻结' : '解除冻结',
        nextFrozen
          ? `已冻结双方队长操作与倒计时${reason ? `（${reason}）` : ''}`
          : '已恢复双方队长正常操作权限'
      );
      state.version += 1;
      const shouldResumeVeto =
        !nextFrozen && state.phase === 'veto' && state.veto.started && !state.veto.completed;
      return {
        ok: true,
        notice: nextFrozen ? '裁判已冻结全房操作流程' : '已解除流程冻结，双方可继续操作',
        sideEffects: nextFrozen
          ? { stopTimer: true }
          : shouldResumeVeto
          ? { resumeVetoTimer: true }
          : undefined
      };
    }

    case 'admin:setTimer': {
      const requestedScope =
        safePayload.scope === 'veto'
          ? 'veto'
          : safePayload.scope === 'draft'
          ? 'draft'
          : state.phase === 'veto'
          ? 'veto'
          : 'draft';

      const parsed = Number.parseInt(String(safePayload.seconds ?? ''), 10);
      if (Number.isNaN(parsed) || parsed < 5 || parsed > 120) {
        return { ok: false, message: '倒计时秒数需为 5~120 的整数' };
      }

      if (requestedScope === 'veto') {
        if (!state.veto.started || state.veto.completed) {
          return { ok: false, message: '仅可在进行中的地图 BP 阶段调整倒计时' };
        }
        state.veto.timerSec = parsed;
        appendAuditLog(state, actorUserId, actorName, '调整 BP 计时', `将当前地图 BP 剩余时间设为 ${parsed} 秒`);
        state.version += 1;
        return { ok: true, notice: `地图 BP 倒计时已调整为 ${parsed} 秒` };
      }

      if (!state.draft.started || state.draft.completed) {
        return { ok: false, message: '仅可在进行中的选人阶段调整倒计时' };
      }
      state.draft.timerSec = parsed;
      appendAuditLog(state, actorUserId, actorName, '调整选人计时', `将当前选人剩余时间设为 ${parsed} 秒`);
      state.version += 1;
      return { ok: true, notice: `选人倒计时已调整为 ${parsed} 秒` };
    }

    case 'admin:draftRollback': {
      if (!state.draft.started) return { ok: false, message: '选人尚未开始' };
      const targetStep = Number(safePayload.stepIndex);
      if (!Number.isInteger(targetStep) || targetStep < 0 || targetStep >= state.draft.stepIndex) {
        return { ok: false, message: '无效的目标回滚步数' };
      }

      // 第 7 手完成会自动收入第 8 人，避免回滚停留在已自动完结的最后 1 人态
      const effectiveStep = targetStep === 7 ? 6 : targetStep;
      const keptHistory = state.draft.history.slice(0, effectiveStep).map((h) => ({ ...h }));
      const nextTeamA = state.captains.A ? [state.captains.A] : [];
      const nextTeamB = state.captains.B ? [state.captains.B] : [];
      for (const item of keptHistory) {
        if (item.team === 'A') nextTeamA.push(item.playerId);
        else nextTeamB.push(item.playerId);
      }

      state.draft.teamA = nextTeamA;
      state.draft.teamB = nextTeamB;
      state.draft.history = keptHistory;
      state.draft.stepIndex = keptHistory.length;
      state.draft.completed = false;
      state.draft.timerSec = 30;
      state.draft.timerRunning = false;
      state.veto = createEmptyVeto();
      state.pickem = createEmptyPickem();
      state.postmatch = createEmptyPostmatch();
      state.phase = 'draft';

      appendAuditLog(
        state,
        actorUserId,
        actorName,
        '回滚选人步骤',
        `将 5EPL 选人精确回滚至第 #${keptHistory.length + 1} 手`
      );
      state.version += 1;
      return {
        ok: true,
        notice: `已回滚至选人第 #${keptHistory.length + 1} 手`,
        sideEffects: { stopTimer: true }
      };
    }

    case 'admin:draftSwapPlayers': {
      if (!state.draft.started) return { ok: false, message: '需在选人开始后才可互换队员' };
      const playerAId = String(safePayload.playerAId || '');
      const playerBId = String(safePayload.playerBId || '');
      const idxA = state.draft.teamA.indexOf(playerAId);
      const idxB = state.draft.teamB.indexOf(playerBId);
      if (idxA === -1 || idxB === -1) {
        return { ok: false, message: '请选择分属 A 队与 B 队的各一名队员进行互换' };
      }

      const pA = getPlayer(state, playerAId);
      const pB = getPlayer(state, playerBId);
      if (!pA || !pB) return { ok: false, message: '队员数据异常' };

      state.draft.teamA[idxA] = playerBId;
      state.draft.teamB[idxB] = playerAId;
      for (const h of state.draft.history) {
        if (h.team === 'A' && h.playerId === playerAId) h.playerId = playerBId;
        else if (h.team === 'B' && h.playerId === playerBId) h.playerId = playerAId;
      }

      if (idxA === 0) {
        state.captains.A = playerBId;
        syncTeamNameToCaptain(state, 'A');
      }
      if (idxB === 0) {
        state.captains.B = playerAId;
        syncTeamNameToCaptain(state, 'B');
      }

      appendAuditLog(
        state,
        actorUserId,
        actorName,
        '强制互换队员',
        `将 ${pA.name} (TEAM A) 与 ${pB.name} (TEAM B) 互换阵容`
      );
      state.version += 1;
      return { ok: true, notice: `已互换 ${pA.name} 与 ${pB.name}` };
    }

    case 'admin:resetDraftOnly': {
      const startRes = startDraftInternal(state);
      if (!startRes.ok) return startRes;
      appendAuditLog(state, actorUserId, actorName, '仅重置选人', '保留 10 人与双队长，重开 5EPL 蛇形选人');
      return {
        ok: true,
        notice: '已仅重置 5EPL 选人（保留 10 人与双队长）',
        sideEffects: { stopTimer: true }
      };
    }

    case 'admin:vetoRollback': {
      const cfg = getSeriesConfig(state);
      if (!state.veto.started) return { ok: false, message: `${cfg.format} 地图 BP 尚未开始` };
      const targetStep = Number(safePayload.stepIndex);
      if (!Number.isInteger(targetStep) || targetStep < 0 || targetStep > state.veto.stepIndex) {
        return { ok: false, message: '无效的 BP 回滚步数' };
      }

      if (targetStep === state.veto.stepIndex) {
        if (!state.veto.awaitingSide) {
          return { ok: false, message: '当前已处于该 BP 步骤' };
        }
        state.veto.awaitingSide = null;
        state.veto.timerSec = 30;
        state.veto.timerRunning = false;
        state.phase = 'veto';
        appendAuditLog(state, actorUserId, actorName, '回滚 BP 选边', `撤销 MAP ${targetStep + 1} 待选边状态`);
        state.version += 1;
        return { ok: true, notice: '已撤销当前待选边状态', sideEffects: { stopTimer: true } };
      }

      const kept = state.veto.history.slice(0, targetStep).map((h) => ({ ...h }));
      const nextBans = [];
      const nextPicks = [];
      kept.forEach((item, idx) => {
        if (item.type === 'BAN') {
          nextBans.push({ mapId: item.mapId, by: item.by, stepNum: idx + 1 });
        } else if (item.type === 'PICK') {
          nextPicks.push({
            mapId: item.mapId,
            mapNum: item.mapNum,
            pickedBy: item.pickedBy,
            sidePicker: item.sidePicker,
            side: item.side
          });
        }
      });

      state.veto.bans = nextBans;
      state.veto.picks = nextPicks;
      state.veto.history = kept;
      state.veto.stepIndex = kept.length;
      state.veto.awaitingSide = null;
      state.veto.decider = null;
      state.veto.completed = false;
      state.veto.timerSec = 30;
      state.veto.timerRunning = false;
      state.postmatch = createEmptyPostmatch();
      state.phase = 'veto';

      appendAuditLog(
        state,
        actorUserId,
        actorName,
        '回滚 BP 步骤',
        `将 ${cfg.format} 地图 BP 精确回滚至第 #${kept.length + 1} 步`
      );
      state.version += 1;
      return { ok: true, notice: `已回滚至 BP 第 #${kept.length + 1} 步`, sideEffects: { stopTimer: true } };
    }

    case 'admin:vetoOverrideSide': {
      const cfg = getSeriesConfig(state);
      const mapNum = Number(safePayload.mapNum);
      const side = safePayload.side === 'T' ? 'T' : (safePayload.side === 'CT' ? 'CT' : '');
      if (!Number.isInteger(mapNum) || mapNum < 1 || mapNum > cfg.pickCount || !side) {
        return { ok: false, message: `无效的图号（1~${cfg.pickCount}）或阵营选择` };
      }
      const pick = state.veto.picks.find((p) => p.mapNum === mapNum);
      if (!pick) return { ok: false, message: `MAP ${mapNum} 尚未完成选图与选边` };

      pick.side = side;
      const histItem = state.veto.history.find((h) => h.type === 'PICK' && h.mapNum === mapNum);
      if (histItem) histItem.side = side;

      appendAuditLog(
        state,
        actorUserId,
        actorName,
        '改判地图选边',
        `改判 MAP ${mapNum} (${pick.mapId}) 由 ${getTeamName(state, pick.sidePicker)} 从 ${side} 阵营开局`
      );
      state.version += 1;
      return { ok: true, notice: `已改判 MAP ${mapNum} 开局阵营为 ${side}` };
    }

    case 'admin:vetoReplaceMap': {
      const cfg = getSeriesConfig(state);
      if (!state.veto.started) return { ok: false, message: `${cfg.format} BP 尚未开始` };
      const targetType = String(safePayload.targetType || '').toUpperCase();
      const targetIndex = Number(safePayload.targetIndex);
      const newMapId = String(safePayload.newMapId || '');

      if (!state.activeMapIds.includes(newMapId)) {
        return { ok: false, message: '新地图必须在当前 7 图池中' };
      }

      let oldMapId = '';
      let targetDesc = '';
      const assignTarget = (val) => {
        if (targetType === 'BAN') {
          if (!Number.isInteger(targetIndex) || !state.veto.bans[targetIndex]) return false;
          oldMapId = state.veto.bans[targetIndex].mapId;
          targetDesc = `BAN ${targetIndex + 1}`;
          if (val) state.veto.bans[targetIndex].mapId = val;
          return true;
        }
        if (targetType === 'PICK') {
          if (!Number.isInteger(targetIndex) || !state.veto.picks[targetIndex]) return false;
          oldMapId = state.veto.picks[targetIndex].mapId;
          targetDesc = `MAP ${state.veto.picks[targetIndex].mapNum}`;
          if (val) state.veto.picks[targetIndex].mapId = val;
          return true;
        }
        if (targetType === 'DECIDER') {
          if (!state.veto.decider) return false;
          oldMapId = state.veto.decider.mapId;
          targetDesc = `MAP ${cfg.deciderMapNum} DECIDER`;
          if (val) state.veto.decider.mapId = val;
          return true;
        }
        return false;
      };

      if (!assignTarget(null)) {
        return { ok: false, message: '未找到目标 BP 地图槽位' };
      }
      if (oldMapId === newMapId) {
        return { ok: false, message: '目标地图未发生变化' };
      }

      // 若新地图已在其他位置使用，则与该位置执行安全互换，保证七图池零重复
      const conflictBanIdx = state.veto.bans.findIndex(
        (b, idx) => b.mapId === newMapId && !(targetType === 'BAN' && idx === targetIndex)
      );
      const conflictPickIdx = state.veto.picks.findIndex(
        (p, idx) => p.mapId === newMapId && !(targetType === 'PICK' && idx === targetIndex)
      );
      const conflictDecider =
        state.veto.decider && state.veto.decider.mapId === newMapId && targetType !== 'DECIDER';
      const conflictAwaiting =
        state.veto.awaitingSide && state.veto.awaitingSide.mapId === newMapId;

      if (conflictBanIdx !== -1) {
        state.veto.bans[conflictBanIdx].mapId = oldMapId;
      } else if (conflictPickIdx !== -1) {
        state.veto.picks[conflictPickIdx].mapId = oldMapId;
      } else if (conflictDecider) {
        state.veto.decider.mapId = oldMapId;
      } else if (conflictAwaiting) {
        state.veto.awaitingSide.mapId = oldMapId;
      }

      assignTarget(newMapId);

      // 重建 history 中的 mapId 以对齐最新 bans/picks
      let banCursor = 0;
      let pickCursor = 0;
      for (const h of state.veto.history) {
        if (h.type === 'BAN' && state.veto.bans[banCursor]) {
          h.mapId = state.veto.bans[banCursor++].mapId;
        } else if (h.type === 'PICK' && state.veto.picks[pickCursor]) {
          h.mapId = state.veto.picks[pickCursor++].mapId;
        }
      }
      syncPostmatchMapIds(state, getSeriesConfig);

      appendAuditLog(
        state,
        actorUserId,
        actorName,
        '替换 BP 地图',
        `将 ${targetDesc} 从 ${oldMapId} 调整为 ${newMapId}`
      );
      state.version += 1;
      return { ok: true, notice: `已将 ${targetDesc} 调整为 ${newMapId}` };
    }

    case 'admin:resetVetoOnly': {
      const cfg = getSeriesConfig(state);
      const vetoRes = startVetoInternal(state);
      if (!vetoRes.ok) return vetoRes;
      appendAuditLog(state, actorUserId, actorName, '仅重置地图 BP', `保留 5v5 阵容与 Pick'Em，重开 ${cfg.format} 地图 BP`);
      return {
        ok: true,
        notice: `已仅重置 ${cfg.format} 地图 BP（保留 5v5 阵容）`,
        sideEffects: vetoRes.sideEffects
      };
    }

    case 'admin:setBanner': {
      const msg = sanitizeText(safePayload.message, 140);
      state.adminControl.refereeBanner = msg;
      appendAuditLog(
        state,
        actorUserId,
        actorName,
        msg ? '发布裁判公告' : '清空裁判公告',
        msg || '移除全房置顶裁判公告横幅'
      );
      state.version += 1;
      return { ok: true, notice: msg ? '已发布全房置顶裁判公告' : '已清除裁判公告' };
    }

    default:
      return { ok: false, message: '不支持的管理员指令' };
  }
}

module.exports = {
  MAX_AUDIT_LOG,
  createEmptyAdminControl,
  ensureAdminStructures,
  isRoomAdminUser,
  resolveActorDisplayName,
  appendAuditLog,
  isUserBanned,
  applyAdminAction
};
