const test = require('node:test');
const assert = require('node:assert/strict');

const {
  ROLES,
  resolvePickSides,
  getDraftPool,
  getUserRoleInRoom,
  computeSeriesSummary,
  computeMvpTally,
  createRoomState,
  joinOrReconnectUser,
  leaveUser,
  applyAction,
  getPublicState
} = require('../server/matchEngine');

function setupTenPlayerRoom() {
  const state = createRoomState({
    roomId: 'CS2-TEST',
    hostUser: { userId: 'u_host', nickname: 'HostCap', avatarColor: '#e6b800', avatarUrl: '' }
  });
  joinOrReconnectUser(state, { userId: 'u_capB', nickname: 'CapB', avatarColor: '#4ea1f3', avatarUrl: '' });
  joinOrReconnectUser(state, { userId: 'u_p3', nickname: 'Player3', avatarColor: '#e89027', avatarUrl: '' });
  const fillRes = applyAction(state, 'u_host', 'player:fillDemo');
  assert.equal(fillRes.ok, true);
  assert.equal(state.players.length, 10);
  return state;
}

test('5EPL 1-2-2-2-1 蛇形选人：自动补齐第 10 人与连带撤销', () => {
  const state = setupTenPlayerRoom();

  const startRes = applyAction(state, 'u_host', 'draft:start');
  assert.equal(startRes.ok, true);
  assert.equal(state.phase, 'draft');
  assert.deepEqual(state.draft.teamA, [state.captains.A]);
  assert.deepEqual(state.draft.teamB, [state.captains.B]);

  // 严格按 A -> B -> B -> A -> A -> B -> B 验证前 7 步权限与顺序
  const expectedOrder = ['A', 'B', 'B', 'A', 'A', 'B', 'B'];
  for (let step = 0; step < 7; step += 1) {
    const turn = expectedOrder[step];
    const wrongActor = turn === 'A' ? 'u_capB' : 'u_p3';
    const rightActor = turn === 'A' ? 'u_host' : 'u_capB';
    const pool = getDraftPool(state);

    // 越权选人被拒绝
    const denied = applyAction(state, wrongActor, 'draft:pick', { playerId: pool[0].id });
    assert.equal(denied.ok, false);

    // 非队员观战者选人也被拒绝
    const specDenied = applyAction(state, 'u_spectator', 'draft:pick', { playerId: pool[0].id });
    assert.equal(specDenied.ok, false);

    // 正确队长选人成功
    const okPick = applyAction(state, rightActor, 'draft:pick', { playerId: pool[0].id });
    assert.equal(okPick.ok, true);
  }

  // 第 7 步选完后自动将第 8 人（剩余最后 1 人）收入 A 队并完成选人
  assert.equal(state.draft.completed, true);
  assert.equal(state.draft.stepIndex, 8);
  assert.equal(state.draft.teamA.length, 5);
  assert.equal(state.draft.teamB.length, 5);
  assert.equal(state.draft.history.at(-1).auto, true);

  // 撤销时连带回退自动收入的那一步与第 7 步
  const undoRes = applyAction(state, 'u_host', 'draft:undo');
  assert.equal(undoRes.ok, true);
  assert.equal(state.draft.completed, false);
  assert.equal(state.draft.stepIndex, 6);
  assert.equal(getDraftPool(state).length, 2);
});

test('BO5 Veto：Ban-Ban-Pick×4-Decider 流程、选边权限与 resolvePickSides', () => {
  const state = setupTenPlayerRoom();
  applyAction(state, 'u_host', 'draft:autoComplete');
  assert.equal(state.draft.completed, true);

  const vetoStart = applyAction(state, 'u_host', 'veto:start');
  assert.equal(vetoStart.ok, true);
  assert.equal(state.phase, 'veto');

  const maps = state.activeMapIds;

  // Step 0: A BAN (B 不能操作)
  assert.equal(applyAction(state, 'u_capB', 'veto:map', { mapId: maps[0] }).ok, false);
  assert.equal(applyAction(state, 'u_host', 'veto:map', { mapId: maps[0] }).ok, true);

  // Step 1: B BAN
  assert.equal(applyAction(state, 'u_capB', 'veto:map', { mapId: maps[1] }).ok, true);

  // Step 2~5: A PICK -> B 选边 -> B PICK -> A 选边 -> A PICK -> B 选边 -> B PICK -> A 选边
  const pickSteps = [
    { picker: 'u_host', sidePicker: 'u_capB', mapId: maps[2], side: 'CT' },
    { picker: 'u_capB', sidePicker: 'u_host', mapId: maps[3], side: 'T' },
    { picker: 'u_host', sidePicker: 'u_capB', mapId: maps[4], side: 'T' },
    { picker: 'u_capB', sidePicker: 'u_host', mapId: maps[5], side: 'CT' }
  ];

  for (const s of pickSteps) {
    assert.equal(applyAction(state, s.picker, 'veto:map', { mapId: s.mapId }).ok, true);
    // 未选边时不能继续选下一张图
    assert.equal(applyAction(state, 'u_host', 'veto:map', { mapId: maps[6] }).ok, false);
    // 非选边方无权选边（除非是房主）
    if (s.sidePicker === 'u_capB') {
      assert.equal(applyAction(state, 'u_p3', 'veto:side', { side: s.side }).ok, false);
    }
    assert.equal(applyAction(state, s.sidePicker, 'veto:side', { side: s.side }).ok, true);
  }

  assert.equal(state.veto.completed, true);
  assert.equal(state.veto.decider.mapId, maps[6]);
  assert.equal(state.veto.decider.sideMode, 'KNIFE');

  // 验证 resolvePickSides（Map 1: A 选图，B 选了 CT -> B 在 CT，A 在 T）
  const map1Sides = resolvePickSides(state.veto.picks[0], state);
  assert.equal(map1Sides.ctTeamKey, 'B');
  assert.equal(map1Sides.tTeamKey, 'A');

  // 撤销并重选 Map 4 选边，验证 decider 会清空重算
  assert.equal(applyAction(state, 'u_host', 'veto:undo').ok, true);
  assert.equal(state.veto.completed, false);
  assert.equal(state.veto.decider, null);
});

test('修复审计缺陷：互换双队长同步更新两侧队名、批量导入裁剪 ELO、删人重置 veto 防崩溃', () => {
  const state = setupTenPlayerRoom();

  // 互换队长 A 与 B，双侧队名应准确互换而非重复
  const capAId = state.captains.A;
  const capBId = state.captains.B;
  const swapRes = applyAction(state, 'u_host', 'captain:set', { slot: 'A', playerId: capBId });
  assert.equal(swapRes.ok, true);
  assert.equal(state.captains.A, capBId);
  assert.equal(state.captains.B, capAId);
  assert.equal(state.room.teamAName, 'TEAM CAPB');
  assert.equal(state.room.teamBName, 'TEAM HOSTCAP');

  // 批量导入极端 ELO 应裁剪至 [500, 4000]，保留真实用户绑定，且不篡改他人已认领 ELO
  const capBOrigElo = state.players.find((p) => p.ownerUserId === 'u_capB').elo;
  const bulkRes = applyAction(state, 'u_host', 'player:bulkImport', {
    text: [
      'HostCap, 99999, IGL 指挥',
      'CapB, 100, AWP 狙击',
      'P3, 100, ENTRY 突破',
      'P4, 2150, FLEX 全能',
      'P5, 2100, SUP 辅助',
      'P6, 2050, LURK 自由人',
      'P7, 2000, SUP 辅助',
      'P8, 1950, FLEX 全能',
      'P9, 1900, ENTRY 突破',
      'P10, 1850, LURK 自由人'
    ].join('\n')
  });
  assert.equal(bulkRes.ok, true);
  assert.equal(state.players[0].elo, 4000);
  assert.equal(state.players[1].elo, capBOrigElo);
  assert.equal(state.players[2].elo, 500);
  assert.equal(state.players[0].ownerUserId, 'u_host');
  assert.equal(state.players[1].ownerUserId, 'u_capB');

  // 跑完一整局直到 summary，然后删掉 1 人，draft/veto 与 phase 必须同时安全重置，且禁止跳回 summary
  applyAction(state, 'u_host', 'draft:autoComplete');
  applyAction(state, 'u_host', 'veto:start');
  for (let i = 0; i < 6; i += 1) {
    applyAction(state, 'u_host', 'veto:map', { mapId: state.activeMapIds[i] }, { force: true });
    if (i >= 2) {
      applyAction(state, 'u_host', 'veto:side', { side: 'CT' }, { force: true });
    }
  }
  assert.equal(applyAction(state, 'u_host', 'phase:set', { phase: 'summary' }).ok, true);

  const removeRes = applyAction(state, 'u_host', 'player:remove', { playerId: state.players[5].id });
  assert.equal(removeRes.ok, true);
  assert.equal(state.phase, 'lobby');
  assert.equal(state.draft.started, false);
  assert.equal(state.draft.teamA.length, 0);
  assert.equal(state.veto.started, false);
  assert.equal(state.veto.completed, false);
  assert.equal(applyAction(state, 'u_host', 'phase:set', { phase: 'summary' }).ok, false);
});

test('多人进房认领预导入槽位、满员入观战、玩家编辑自身槽位及房主离房顺延', () => {
  const state = createRoomState({
    roomId: 'CS2-CLOUD',
    hostUser: { userId: 'u1', nickname: 'HostOne', avatarColor: '#e6b800', avatarUrl: '' }
  });
  applyAction(state, 'u1', 'player:fillDemo');

  // 真实玩家以与示例名单同名进房，应自动认领未绑定槽位而不是挤爆 10 人限制
  const joinRes = joinOrReconnectUser(state, {
    userId: 'u_kaze',
    nickname: 'kaze_entry',
    avatarColor: '#22c55e',
    avatarUrl: ''
  });
  assert.equal(joinRes.spectator, false);
  assert.equal(state.players.length, 10);
  assert.equal(getUserRoleInRoom(state, 'u_kaze'), 'player');

  // 第 11 人（不同名）进房应进入观战席
  const specJoin = joinOrReconnectUser(state, {
    userId: 'u_obs',
    nickname: 'Observer99',
    avatarColor: '#a855f7',
    avatarUrl: ''
  });
  assert.equal(specJoin.spectator, true);
  assert.equal(specJoin.role, 'spectator');

  // 普通队员可以改自己的位置与 ELO，但不能改别人；房主也不能改他人已认领 ELO
  const kazeSlot = state.players.find((p) => p.ownerUserId === 'u_kaze');
  const otherSlot = state.players.find((p) => p.ownerUserId !== 'u_kaze');
  const selfEdit = applyAction(state, 'u_kaze', 'player:edit', {
    playerId: kazeSlot.id,
    role: ROLES[5],
    elo: 3999
  });
  assert.equal(selfEdit.ok, true);
  assert.equal(kazeSlot.role, ROLES[5]);
  assert.equal(kazeSlot.elo, 3999);
  assert.equal(applyAction(state, 'u1', 'player:edit', { playerId: kazeSlot.id, elo: 1500 }).ok, false);
  assert.equal(applyAction(state, 'u_kaze', 'player:edit', { playerId: otherSlot.id, name: 'Hacked' }).ok, false);

  // 房主离房后，房主权限应自动顺延给在线真实玩家 u_kaze
  leaveUser(state, 'u1', ['u_kaze', 'u_obs']);
  assert.equal(state.hostUserId, 'u_kaze');
  assert.equal(getUserRoleInRoom(state, 'u_kaze'), 'host');

  const pub = getPublicState(state, ['u_kaze', 'u_obs']);
  assert.equal(pub.onlineCount, 2);
  assert.equal(pub.spectatorCount, 1);
  assert.equal('passwordHash' in pub, false);
});

test("观战席 Pick'Em 胜负竞猜：选人前后限制、模式切换、白名单校验与封盘锁定", () => {
  const state = setupTenPlayerRoom();
  joinOrReconnectUser(state, { userId: 'u_spec1', nickname: 'CasterOne', avatarColor: '#a855f7', avatarUrl: '' });
  joinOrReconnectUser(state, { userId: 'u_spec2', nickname: 'CasterTwo', avatarColor: '#22c55e', avatarUrl: '' });

  // 选人未完成前禁止投票
  assert.equal(applyAction(state, 'u_spec1', 'pickem:vote', { winner: 'A', seriesScore: '3-1' }).ok, false);

  // 完成选人后开放竞猜
  assert.equal(applyAction(state, 'u_host', 'draft:autoComplete').ok, true);

  // 非法参数与非房间成员校验
  assert.equal(applyAction(state, 'u_outsider', 'pickem:vote', { winner: 'A' }).ok, false);
  assert.equal(applyAction(state, 'u_spec1', 'pickem:vote', { winner: 'C' }).ok, false);
  assert.equal(applyAction(state, 'u_spec1', 'pickem:vote', { winner: 'A', seriesScore: '4-0' }).ok, false);
  assert.equal(applyAction(state, 'u_spec1', 'pickem:vote', { winner: 'A', seriesScore: '<script>' }).ok, false);

  // 观战席与队员均可正常投票，且同用户改票按 userId 去重
  assert.equal(applyAction(state, 'u_spec1', 'pickem:vote', { winner: 'A', seriesScore: '3-2' }).ok, true);
  assert.equal(applyAction(state, 'u_spec1', 'pickem:vote', { winner: 'B', seriesScore: '3-1' }).ok, true);
  assert.equal(applyAction(state, 'u_p3', 'pickem:vote', { winner: 'A' }).ok, true);

  let pub = getPublicState(state, ['u_host', 'u_spec1', 'u_p3']);
  assert.equal(pub.pickem.votes.length, 2);
  const spec1Vote = pub.pickem.votes.find((v) => v.userId === 'u_spec1');
  assert.equal(spec1Vote.winner, 'B');
  assert.equal(spec1Vote.seriesScore, '3-1');
  assert.equal(spec1Vote.isSpectator, true);

  // 非房主不得切换模式或封盘
  assert.equal(applyAction(state, 'u_spec1', 'pickem:setMode', { spectatorOnly: true }).ok, false);
  assert.equal(applyAction(state, 'u_spec1', 'pickem:toggleLock', { locked: true }).ok, false);

  // 房主开启仅观战席模式后，队员无法新投/改票，观战席仍可投
  assert.equal(applyAction(state, 'u_host', 'pickem:setMode', { spectatorOnly: true }).ok, true);
  assert.equal(applyAction(state, 'u_p3', 'pickem:vote', { winner: 'B' }).ok, false);
  assert.equal(applyAction(state, 'u_spec2', 'pickem:vote', { winner: 'A', seriesScore: '3-0' }).ok, true);

  // 房主封盘后所有人均不可改票
  assert.equal(applyAction(state, 'u_host', 'pickem:toggleLock', { locked: true }).ok, true);
  assert.equal(applyAction(state, 'u_spec2', 'pickem:vote', { winner: 'B' }).ok, false);

  // 重置对局后应清空所有 Pick'Em 数据
  assert.equal(applyAction(state, 'u_host', 'match:reset').ok, true);
  pub = getPublicState(state, ['u_host']);
  assert.equal(pub.pickem.votes.length, 0);
  assert.equal(pub.pickem.locked, false);
  assert.equal(pub.pickem.spectatorOnly, false);
});

test('赛后比分录入、BO5 决胜自动封盘与赛后 MVP 投票统计', () => {
  const state = setupTenPlayerRoom();
  joinOrReconnectUser(state, { userId: 'u_spec', nickname: 'ObsJudge', avatarColor: '#a855f7', avatarUrl: '' });
  applyAction(state, 'u_host', 'draft:autoComplete');

  // 未完成 Veto 前不得录比分与投 MVP
  assert.equal(applyAction(state, 'u_host', 'postmatch:setMapScore', { mapNum: 1, scoreA: 13, scoreB: 9 }).ok, false);
  assert.equal(applyAction(state, 'u_spec', 'postmatch:voteMvp', { playerId: state.draft.teamA[0] }).ok, false);

  // 走完 BO5 Veto
  applyAction(state, 'u_host', 'veto:start');
  for (let i = 0; i < 6; i += 1) {
    applyAction(state, 'u_host', 'veto:map', { mapId: state.activeMapIds[i] }, { force: true });
    if (i >= 2) applyAction(state, 'u_host', 'veto:side', { side: 'CT' }, { force: true });
  }
  assert.equal(state.veto.completed, true);

  // 非房主不得录入比分或锁定 MVP 投票
  assert.equal(applyAction(state, 'u_spec', 'postmatch:setMapScore', { mapNum: 1, scoreA: 13, scoreB: 8 }).ok, false);
  assert.equal(applyAction(state, 'u_spec', 'postmatch:toggleMvpVoting', { open: false }).ok, false);

  // 非法比分与非法场次编号被拒
  assert.equal(applyAction(state, 'u_host', 'postmatch:setMapScore', { mapNum: 6, scoreA: 13, scoreB: 8 }).ok, false);
  assert.equal(applyAction(state, 'u_host', 'postmatch:setMapScore', { mapNum: 1, scoreA: -1, scoreB: 13 }).ok, false);
  assert.equal(applyAction(state, 'u_host', 'postmatch:setMapScore', { mapNum: 1, scoreA: 13.5, scoreB: 9 }).ok, false);
  assert.equal(applyAction(state, 'u_host', 'postmatch:setMapScore', { mapNum: 1, scoreA: 100, scoreB: 9 }).ok, false);
  assert.equal(applyAction(state, 'u_host', 'postmatch:setMapScore', { mapNum: 1, scoreA: 13, scoreB: '' }).ok, false);

  // 观战席赛前投票
  assert.equal(applyAction(state, 'u_spec', 'pickem:vote', { winner: 'A', seriesScore: '3-1' }).ok, true);

  // 房主录入 4 张图比分（A 3:1 获胜），应自动锁定 Pick'Em 并设置 finishedAt
  assert.equal(applyAction(state, 'u_host', 'postmatch:setMapScore', { mapNum: 1, scoreA: 13, scoreB: 8 }).ok, true);
  assert.equal(applyAction(state, 'u_host', 'postmatch:setMapScore', { mapNum: 2, scoreA: 11, scoreB: 13 }).ok, true);
  assert.equal(applyAction(state, 'u_host', 'postmatch:setMapScore', { mapNum: 3, scoreA: 16, scoreB: 14 }).ok, true);
  assert.equal(state.pickem.locked, false);

  const winRes = applyAction(state, 'u_host', 'postmatch:setMapScore', { mapNum: 4, scoreA: 13, scoreB: 5 });
  assert.equal(winRes.ok, true);
  assert.equal(state.pickem.locked, true);
  assert.ok(typeof state.postmatch.finishedAt === 'number' && state.postmatch.finishedAt > 0);

  const summary = computeSeriesSummary(state);
  assert.equal(summary.winsA, 3);
  assert.equal(summary.winsB, 1);
  assert.equal(summary.totalRoundsA, 53);
  assert.equal(summary.totalRoundsB, 40);
  assert.equal(summary.seriesWinner, 'A');
  assert.equal(summary.winningScoreLabel, '3-1');

  // 清除第 4 图后应撤销胜者与完成时间
  assert.equal(applyAction(state, 'u_host', 'postmatch:setMapScore', { mapNum: 4, scoreA: null, scoreB: null }).ok, true);
  assert.equal(computeSeriesSummary(state).seriesWinner, null);
  assert.equal(state.postmatch.finishedAt, null);

  // MVP 投票：白名单校验、改票与并列第一统计
  const starA = state.draft.teamA[0];
  const starB = state.draft.teamB[0];
  assert.equal(applyAction(state, 'u_spec', 'postmatch:voteMvp', { playerId: 'non_existent' }).ok, false);
  assert.equal(applyAction(state, 'u_spec', 'postmatch:voteMvp', { playerId: starB }).ok, true);
  assert.equal(applyAction(state, 'u_spec', 'postmatch:voteMvp', { playerId: starA }).ok, true);
  assert.equal(applyAction(state, 'u_host', 'postmatch:voteMvp', { playerId: starB }).ok, true);

  let tally = computeMvpTally(state);
  assert.equal(tally.totalVotes, 2);
  assert.equal(tally.maxVotes, 1);
  assert.deepEqual(tally.leaders.sort(), [starA, starB].sort());

  // 再投一票打破并列，随后房主锁定 MVP 投票
  assert.equal(applyAction(state, 'u_capB', 'postmatch:voteMvp', { playerId: starA }).ok, true);
  tally = computeMvpTally(state);
  assert.equal(tally.totalVotes, 3);
  assert.deepEqual(tally.leaders, [starA]);

  assert.equal(applyAction(state, 'u_host', 'postmatch:toggleMvpVoting', { open: false }).ok, true);
  assert.equal(applyAction(state, 'u_host', 'postmatch:voteMvp', { playerId: starB }).ok, false);
});

test('ELO 本人独占权限、固定 6 槽位观众席自由切座及 Ready Check', () => {
  const state = createRoomState({
    roomId: 'SEAT-01',
    hostUser: {
      userId: 'u1',
      nickname: 'HostOne',
      avatarColor: '#e6b800',
      avatarUrl: '',
      elo: 2650,
      role: ROLES[1]
    }
  });
  assert.equal(state.players[0].elo, 2650);
  assert.equal(state.players[0].role, ROLES[1]);

  // 未认领占位槽房主可预设 ELO，认领后归属选手本人
  assert.equal(applyAction(state, 'u1', 'player:add', { name: 'GuestSlot', elo: 1850, role: ROLES[2] }).ok, true);
  const slot2 = state.players[1];
  assert.equal(slot2.elo, 1850);
  assert.equal(applyAction(state, 'u1', 'player:edit', { playerId: slot2.id, elo: 1900 }).ok, true);
  assert.equal(slot2.elo, 1900);

  // 玩家 u2 带本人 ELO 认领同名槽位，之后房主不得改其 ELO，但可改昵称/位置
  joinOrReconnectUser(state, {
    userId: 'u2',
    nickname: 'GuestSlot',
    avatarColor: '#4ea1f3',
    avatarUrl: '',
    elo: 2350,
    role: ROLES[3]
  });
  assert.equal(slot2.ownerUserId, 'u2');
  assert.equal(slot2.elo, 2350);
  assert.equal(applyAction(state, 'u1', 'player:edit', { playerId: slot2.id, elo: 1200 }).ok, false);
  assert.equal(applyAction(state, 'u1', 'player:edit', { playerId: slot2.id, role: ROLES[4] }).ok, true);
  assert.equal(slot2.role, ROLES[4]);

  // Ready Check 与准备状态切换
  assert.equal(applyAction(state, 'u2', 'player:toggleReady').ok, true);
  assert.equal(slot2.ready, true);
  const rcRes = applyAction(state, 'u1', 'lobby:readyCheck');
  assert.equal(rcRes.ok, true);
  assert.ok(state.room.readyCheckAt > 0);
  // 本人修改 ELO 会重置就绪状态
  assert.equal(applyAction(state, 'u2', 'player:edit', { playerId: slot2.id, elo: 2400 }).ok, true);
  assert.equal(slot2.ready, false);

  // 房主切去观战席，仍保留房主权；只剩 1 名队员时队长 B 保留，待切回后自动补回队长 A
  assert.equal(applyAction(state, 'u1', 'seat:switch', { target: 'spectator' }).ok, true);
  assert.equal(state.hostUserId, 'u1');
  assert.equal(state.players.length, 1);
  assert.equal(state.spectators.length, 1);
  assert.equal(state.spectators[0].elo, 2650);
  assert.equal(state.captains.A, null);
  assert.equal(state.captains.B, slot2.id);

  assert.equal(applyAction(state, 'u1', 'seat:switch', { target: 'player' }).ok, true);
  assert.equal(state.players.length, 2);
  assert.equal(state.spectators.length, 0);
  const u1Rejoined = state.players.find((p) => p.ownerUserId === 'u1');
  assert.equal(u1Rejoined.elo, 2650);
  assert.equal(u1Rejoined.role, ROLES[1]);
  assert.equal(state.captains.A, u1Rejoined.id);

  // 补满 10 人后，观众席最多容纳 6 人，第 7 名观众进房被拒
  assert.equal(applyAction(state, 'u1', 'player:fillDemo').ok, true);
  assert.equal(state.players.length, 10);
  for (let i = 1; i <= 6; i += 1) {
    const spRes = joinOrReconnectUser(state, {
      userId: `u_spec_${i}`,
      nickname: `Spec${i}`,
      avatarColor: '#a855f7',
      avatarUrl: ''
    });
    assert.equal(spRes.ok, true);
    assert.equal(spRes.spectator, true);
  }
  assert.equal(state.spectators.length, 6);

  const overflowRes = joinOrReconnectUser(state, {
    userId: 'u_spec_7',
    nickname: 'Spec7',
    avatarColor: '#22c55e',
    avatarUrl: ''
  });
  assert.equal(overflowRes.ok, false);
  assert.equal(overflowRes.full, true);

  // 观众席已满 6 人时，参赛选手无法切去观战
  assert.equal(applyAction(state, 'u2', 'seat:switch', { target: 'spectator' }).ok, false);

  // 开选后禁止自切与修改 ELO
  assert.equal(applyAction(state, 'u1', 'draft:start').ok, true);
  assert.equal(applyAction(state, 'u2', 'player:edit', { playerId: slot2.id, elo: 2500 }).ok, false);
  assert.equal(applyAction(state, 'u2', 'seat:switch', { target: 'spectator' }).ok, false);
});

test('BO3 赛制全流程：Ban-Ban-Pick×2-Ban×2-Decider(Map3)、PickEm 2-0/2-1 与 2 胜决胜', () => {
  const state = setupTenPlayerRoom();
  assert.equal(applyAction(state, 'u_host', 'room:updateMeta', { seriesFormat: 'BO3' }).ok, true);
  assert.equal(state.room.seriesFormat, 'BO3');
  assert.match(state.room.title, /BO3/);

  assert.equal(applyAction(state, 'u_host', 'draft:autoComplete').ok, true);
  // BO3 仅接受 2-0 / 2-1，拒绝 3-0
  assert.equal(applyAction(state, 'u_p3', 'pickem:vote', { winner: 'A', seriesScore: '3-0' }).ok, false);
  assert.equal(applyAction(state, 'u_p3', 'pickem:vote', { winner: 'A', seriesScore: '2-1' }).ok, true);

  // BP 开始后禁止切换赛制
  const vetoStart = applyAction(state, 'u_host', 'veto:start');
  assert.equal(vetoStart.ok, true);
  assert.equal(vetoStart.sideEffects?.startTimer, 'veto');
  assert.equal(applyAction(state, 'u_host', 'room:updateMeta', { seriesFormat: 'BO5' }).ok, false);

  const maps = state.activeMapIds;
  // Step 0: A BAN, Step 1: B BAN
  assert.equal(applyAction(state, 'u_host', 'veto:map', { mapId: maps[0] }).ok, true);
  assert.equal(applyAction(state, 'u_capB', 'veto:map', { mapId: maps[1] }).ok, true);
  // Step 2: A PICK MAP 1 -> B 选边
  assert.equal(applyAction(state, 'u_host', 'veto:map', { mapId: maps[2] }).ok, true);
  assert.equal(applyAction(state, 'u_capB', 'veto:side', { side: 'CT' }).ok, true);
  // Step 3: B PICK MAP 2 -> A 选边
  assert.equal(applyAction(state, 'u_capB', 'veto:map', { mapId: maps[3] }).ok, true);
  assert.equal(applyAction(state, 'u_host', 'veto:side', { side: 'T' }).ok, true);
  // Step 4: A BAN 3, Step 5: B BAN 4 -> 自动产生 MAP 3 DECIDER 并完成 Veto
  assert.equal(applyAction(state, 'u_host', 'veto:map', { mapId: maps[4] }).ok, true);
  const finalStepRes = applyAction(state, 'u_capB', 'veto:map', { mapId: maps[5] });
  assert.equal(finalStepRes.ok, true);
  assert.equal(state.veto.completed, true);
  assert.equal(state.veto.bans.length, 4);
  assert.equal(state.veto.picks.length, 2);
  assert.equal(state.veto.decider.mapId, maps[6]);
  assert.equal(finalStepRes.sideEffects?.stopTimer, true);

  // 录分验证：BO3 禁止 mapNum 4，2 胜自动决胜封盘
  assert.equal(applyAction(state, 'u_host', 'postmatch:setMapScore', { mapNum: 4, scoreA: 13, scoreB: 5 }).ok, false);
  assert.equal(applyAction(state, 'u_host', 'postmatch:setMapScore', { mapNum: 1, scoreA: 13, scoreB: 9 }).ok, true);
  assert.equal(state.pickem.locked, false);
  assert.equal(applyAction(state, 'u_host', 'postmatch:setMapScore', { mapNum: 2, scoreA: 10, scoreB: 13 }).ok, true);
  assert.equal(state.pickem.locked, false);
  assert.equal(applyAction(state, 'u_host', 'postmatch:setMapScore', { mapNum: 3, scoreA: 13, scoreB: 11 }).ok, true);
  assert.equal(state.pickem.locked, true);

  const summary = computeSeriesSummary(state);
  assert.equal(summary.winsA, 2);
  assert.equal(summary.winsB, 1);
  assert.equal(summary.seriesWinner, 'A');
  assert.equal(summary.winningScoreLabel, '2-1');
});
