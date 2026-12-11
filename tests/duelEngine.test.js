const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createRoomState,
  joinOrReconnectUser,
  applyAction,
  getPublicState
} = require('../server/matchEngine');

function createDuelRoomWithPlayers(playerCount, elos = []) {
  const hostUser = {
    userId: 'u_host',
    nickname: 'DuelHost',
    avatarColor: '#e6b800',
    elo: elos[0] ?? 2200
  };
  const state = createRoomState({ roomId: 'DUEL-TEST', hostUser });
  assert.equal(
    applyAction(state, 'u_host', 'room:updateMeta', { seriesFormat: '1V1' }).ok,
    true
  );

  for (let i = 1; i < playerCount; i += 1) {
    const res = joinOrReconnectUser(state, {
      userId: `u_${i + 1}`,
      nickname: `Solo_${String(i + 1).padStart(2, '0')}`,
      elo: elos[i] ?? 2200 - i * 40
    });
    assert.equal(res.ok, true);
    assert.equal(res.spectator, false);
  }
  return state;
}

test('1v1 赛制支持 2~16 人弹性参赛与 6 槽位观众席，且超过 10 人禁切回 BO3/BO5', () => {
  const state = createDuelRoomWithPlayers(16);
  assert.equal(state.players.length, 16);

  // 超过 10 人时切回 BO5 / BO3 必须被拒绝
  const switchBackDenied = applyAction(state, 'u_host', 'room:updateMeta', {
    seriesFormat: 'BO5'
  });
  assert.equal(switchBackDenied.ok, false);
  assert.match(switchBackDenied.message, /10 人以内/);

  // 第 17~22 人进入固定 6 槽位观众席
  for (let s = 1; s <= 6; s += 1) {
    const specJoin = joinOrReconnectUser(state, {
      userId: `spec_${s}`,
      nickname: `Spec_${s}`,
      elo: 1950
    });
    assert.equal(specJoin.ok, true);
    assert.equal(specJoin.spectator, true);
  }
  assert.equal(state.spectators.length, 6);

  // 第 23 人（16+6 全满）被拒绝进房
  const overflowJoin = joinOrReconnectUser(state, {
    userId: 'overflow_user',
    nickname: 'OverflowVisitor'
  });
  assert.equal(overflowJoin.ok, false);
  assert.equal(overflowJoin.full, true);

  // 1v1 禁止切入 5v5 draft/veto 阶段
  assert.equal(applyAction(state, 'u_host', 'phase:set', { phase: 'draft' }).ok, false);
  assert.equal(applyAction(state, 'u_host', 'phase:set', { phase: 'veto' }).ok, false);

  // 移除 6 名选手降至 10 人后即可顺利切回 BO3，同时也可通过 fillDemo 在 1V1 补至 8 或 16 人
  for (let i = 0; i < 6; i += 1) {
    const rmId = state.players[state.players.length - 1].id;
    assert.equal(applyAction(state, 'u_host', 'player:remove', { playerId: rmId }).ok, true);
  }
  assert.equal(state.players.length, 10);
  assert.equal(applyAction(state, 'u_host', 'room:updateMeta', { seriesFormat: 'BO3' }).ok, true);
});

test('每轮全对局同步并排开打（8 人 4 场全 live、16 人 8 场全 live）、暂停恢复与撤销重打', () => {
  const state = createDuelRoomWithPlayers(8);
  assert.equal(
    applyAction(state, 'u_host', 'duel:updateConfig', {
      ruleNote: 'MR35 (先拿35分)',
      totalRounds: 3
    }).ok,
    true
  );

  const startRes = applyAction(state, 'u_host', 'duel:start');
  assert.equal(startRes.ok, true);
  assert.equal(state.phase, 'duel');
  assert.equal(state.duel.started, true);

  let pub = getPublicState(state, ['u_host']);
  assert.equal(pub.duel.config.fixedMapName, undefined);
  assert.equal(pub.duel.config.ruleNote, 'MR35 (先拿35分)');
  assert.equal(pub.duel.config.startRating, 1000);
  assert.equal(pub.duel.config.stageCount, 4);
  assert.equal(pub.duel.currentRound, 1);
  assert.equal(pub.duel.matches.length, 4);

  // 所有选手起始单挑排位分均统一为 1000，且各自保留 5E ELO 种子序
  assert.equal(pub.duel.standings.every((st) => st.startRating === 1000 && st.rating === 1000), true);
  assert.equal(pub.duel.participants.find((p) => p.ownerUserId === 'u_host').seedElo, 2200);
  assert.equal(pub.duel.participants.find((p) => p.ownerUserId === 'u_host').seedRank, 1);

  // 校验首轮瑞士轮战绩池（全部在 0-0 池）
  assert.equal(pub.duel.swissPools.rounds.length, 1);
  assert.equal(pub.duel.swissPools.rounds[0].buckets[0].key, '0-0');
  assert.equal(pub.duel.swissPools.rounds[0].buckets[0].matchIds.length, 4);

  // 8 人首轮 4 场对局应全部同步进入 live（0 场候场），且舞台 1..4 互不重叠、选手互不重叠
  const liveMatches = pub.duel.matches.filter((m) => m.status === 'live');
  const queuedMatches = pub.duel.matches.filter((m) => m.status === 'queued');
  assert.equal(liveMatches.length, 4);
  assert.equal(queuedMatches.length, 0);
  assert.deepEqual(
    liveMatches.map((m) => m.stage).sort((a, b) => a - b),
    [1, 2, 3, 4]
  );

  const livePlayers = new Set();
  for (const m of liveMatches) {
    assert.equal(livePlayers.has(m.p1Id), false);
    assert.equal(livePlayers.has(m.p2Id), false);
    livePlayers.add(m.p1Id);
    livePlayers.add(m.p2Id);
  }

  // 开赛后 ELO 与切座均应锁定
  const editLocked = applyAction(state, 'u_host', 'player:edit', {
    playerId: state.players[0].id,
    elo: 2999
  });
  assert.equal(editLocked.ok, false);
  const seatLocked = applyAction(state, 'u_2', 'seat:switch', { target: 'spectator' });
  assert.equal(seatLocked.ok, false);

  // 房主可将第 4 台临时暂停并再恢复派上 4 号台（支持 1..8 动态舞台编号）
  const stage4Match = liveMatches.find((m) => m.stage === 4);
  assert.ok(stage4Match);
  assert.equal(
    applyAction(state, 'u_host', 'duel:unassignStage', { matchId: stage4Match.id }).ok,
    true
  );
  assert.equal(state.duel.matches.find((m) => m.id === stage4Match.id).status, 'queued');
  assert.equal(
    applyAction(state, 'u_host', 'duel:assignStage', { matchId: stage4Match.id, stage: 4 }).ok,
    true
  );
  assert.equal(state.duel.matches.find((m) => m.id === stage4Match.id).status, 'live');
  assert.equal(state.duel.matches.find((m) => m.id === stage4Match.id).stage, 4);

  // 舞台 2 完赛后（MR35 比分 35:18），其余 3 场仍保持 live；撤销后舞台 2 立即重新回到 live
  const stage2Match = liveMatches.find((m) => m.stage === 2);
  assert.ok(stage2Match);
  const submitRes = applyAction(state, 'u_host', 'duel:submitScore', {
    matchId: stage2Match.id,
    score1: 35,
    score2: 18
  });
  assert.equal(submitRes.ok, true);

  pub = getPublicState(state, ['u_host']);
  assert.equal(pub.duel.matches.filter((m) => m.status === 'completed').length, 1);
  assert.equal(pub.duel.matches.filter((m) => m.status === 'live').length, 3);

  assert.equal(
    applyAction(state, 'u_host', 'duel:revertMatch', { matchId: stage2Match.id }).ok,
    true
  );
  pub = getPublicState(state, ['u_host']);
  assert.equal(pub.duel.matches.find((m) => m.id === stage2Match.id).status, 'live');
  assert.equal(pub.duel.matches.filter((m) => m.status === 'live').length, 4);

  // 额外校验 16 人满编开赛时 8 场全部同步开打（stageCount = 8, queued = 0）
  const full16 = createDuelRoomWithPlayers(16);
  assert.equal(applyAction(full16, 'u_host', 'duel:start').ok, true);
  const pub16 = getPublicState(full16, ['u_host']);
  assert.equal(pub16.duel.config.stageCount, 8);
  assert.equal(pub16.duel.matches.filter((m) => m.status === 'live').length, 8);
  assert.equal(pub16.duel.matches.filter((m) => m.status === 'queued').length, 0);
});

test('统一 1000 起步 + 5E 种子排序、MR35 分差倍率、瑞士轮分池与爆冷零和重算', () => {
  // 构建 4 名选手（按 5E ELO 降序折半种子首轮配对：p_1(2250) vs p_3(2050), p_2(2200) vs p_4(1900)）
  const state = createDuelRoomWithPlayers(4, [2250, 2200, 2050, 1900]);
  assert.equal(
    applyAction(state, 'u_host', 'duel:updateConfig', { seedingMode: 'elo', totalRounds: 3 }).ok,
    true
  );
  assert.equal(applyAction(state, 'u_host', 'duel:start').ok, true);

  const r1Matches = state.duel.matches.filter((m) => m.round === 1);
  assert.equal(r1Matches.length, 2);

  const mA = r1Matches[0]; // seed #1 (2250) vs seed #3 (2050)
  const mB = r1Matches[1]; // seed #2 (2200) vs seed #4 (1900)

  // 场景 1：MR35 险胜 35:34（分差小，倍率低）
  assert.equal(
    applyAction(state, 'u_host', 'duel:submitScore', {
      matchId: mA.id,
      score1: 35,
      score2: 34
    }).ok,
    true
  );
  const closeDelta = state.duel.matches.find((m) => m.id === mA.id).ratingDelta;

  // 改判成 35:10 大比分碾压后，同一场对阵的排位分变动应严格更大
  assert.equal(
    applyAction(state, 'u_host', 'duel:editResult', {
      matchId: mA.id,
      score1: 35,
      score2: 10
    }).ok,
    true
  );
  const stompDelta = state.duel.matches.find((m) => m.id === mA.id).ratingDelta;
  assert.ok(
    stompDelta > closeDelta,
    `期望 MR35 碾压加分(${stompDelta}) > 险胜加分(${closeDelta})`
  );

  // 场景 2：mB 中低 5E 种子 (1900) 以 35:25 爆冷击败高 5E 种子 (2200)，验证回退 5E 种子「爆冷之王」
  assert.equal(
    applyAction(state, 'u_host', 'duel:submitScore', {
      matchId: mB.id,
      score1: 25,
      score2: 35
    }).ok,
    true
  );
  let pub = getPublicState(state);
  const upsetSeedAward = pub.duel.awards.find((a) => a.id === 'upsetKing');
  assert.ok(upsetSeedAward);
  assert.equal(upsetSeedAward.playerId, mB.p2Id);
  assert.match(upsetSeedAward.metric, /5E 种子/);

  // 零和守恒检查：全员起始 1000，所有选手净变动之和应为 0
  assert.equal(pub.duel.standings.reduce((acc, st) => acc + st.ratingDelta, 0), 0);

  // 推进第 2 轮：应分成 1-0 池与 0-1 池两个战绩池
  assert.equal(applyAction(state, 'u_host', 'duel:nextRound').ok, true);
  pub = getPublicState(state);
  assert.equal(pub.duel.swissPools.rounds.length, 2);
  const r2Buckets = pub.duel.swissPools.rounds[1].buckets;
  assert.deepEqual(
    r2Buckets.map((b) => b.key),
    ['1-0', '0-1']
  );
  assert.deepEqual(
    pub.duel.swissPools.currentBuckets.map((b) => b.key),
    ['1-0', '0-1']
  );

  // 在第 2 轮 1-0 池中，若当前实时排位分较低者以 35:12 击败较高者，触发实时排位分「爆冷之王」
  const r2HighPoolMatch = pub.duel.matches.find((m) => m.round === 2 && m.poolKey === '1-0');
  assert.ok(r2HighPoolMatch);
  const stP1 = pub.duel.standings.find((s) => s.playerId === r2HighPoolMatch.p1Id);
  const stP2 = pub.duel.standings.find((s) => s.playerId === r2HighPoolMatch.p2Id);
  const lowerWinsFirst = stP1.rating <= stP2.rating;
  assert.equal(
    applyAction(state, 'u_host', 'duel:submitScore', {
      matchId: r2HighPoolMatch.id,
      score1: lowerWinsFirst ? 35 : 12,
      score2: lowerWinsFirst ? 12 : 35
    }).ok,
    true
  );

  const pub2 = getPublicState(state);
  assert.equal(pub2.duel.standings.reduce((acc, st) => acc + st.ratingDelta, 0), 0);
  const finalUpsetAward = pub2.duel.awards.find((a) => a.id === 'upsetKing');
  assert.ok(finalUpsetAward);
  assert.equal(finalUpsetAward.playerId, lowerWinsFirst ? stP1.playerId : stP2.playerId);
});

test('自助报分确认/异议退回、奇数瑞士轮不重赛不重复轮空、退赛与舞台押注全流程验证', () => {
  // 5 人参赛（奇数，第 1 轮会产生 2 场对局 + 1 人 BYE 轮空），加 1 名切入观战席成员
  const state = createDuelRoomWithPlayers(5, [2300, 2200, 2100, 2000, 1900]);
  assert.equal(
    joinOrReconnectUser(state, { userId: 'u_spec', nickname: 'SpecWatcher', elo: 1800 }).ok,
    true
  );
  assert.equal(
    applyAction(state, 'u_spec', 'seat:switch', { target: 'spectator' }).ok,
    true
  );
  assert.equal(
    applyAction(state, 'u_host', 'duel:updateConfig', {
      seedingMode: 'elo',
      totalRounds: 3,
      allowPlayerReport: true
    }).ok,
    true
  );
  assert.equal(applyAction(state, 'u_host', 'duel:start').ok, true);

  const r1Live = state.duel.matches.filter((m) => m.round === 1 && m.status === 'live');
  const r1Bye = state.duel.matches.filter((m) => m.round === 1 && m.status === 'bye');
  assert.equal(r1Live.length, 2);
  assert.equal(r1Bye.length, 1);

  // 选出不包含房主 u_host 的那一场用于测试纯普通选手之间的自助报分、异议与对手确认
  const isHostMatch = (m) => {
    const o1 = state.players.find((p) => p.id === m.p1Id)?.ownerUserId;
    const o2 = state.players.find((p) => p.id === m.p2Id)?.ownerUserId;
    return o1 === 'u_host' || o2 === 'u_host';
  };
  const m1 = r1Live.find((m) => !isHostMatch(m));
  const m2 = r1Live.find((m) => isHostMatch(m));
  assert.ok(m1 && m2);
  const p1Owner = state.players.find((p) => p.id === m1.p1Id).ownerUserId;
  const p2Owner = state.players.find((p) => p.id === m1.p2Id).ownerUserId;
  const m2PlayerOwner = state.players.find((p) => p.id === m2.p1Id).ownerUserId;

  // 选手不可对自己的舞台押注
  assert.equal(
    applyAction(state, p1Owner, 'duel:bet', { matchId: m1.id, pickPlayerId: m1.p1Id }).ok,
    false
  );
  // 观众席与非本场候场/他台选手允许对 m1 押注
  assert.equal(
    applyAction(state, 'u_spec', 'duel:bet', { matchId: m1.id, pickPlayerId: m1.p2Id }).ok,
    true
  );
  assert.equal(
    applyAction(state, m2PlayerOwner, 'duel:bet', { matchId: m1.id, pickPlayerId: m1.p1Id }).ok,
    true
  );

  // p2 选手自助报分 7:9 -> 进入 pending_confirm；自己不能确认自己的提交
  assert.equal(
    applyAction(state, p2Owner, 'duel:submitScore', {
      matchId: m1.id,
      score1: 7,
      score2: 9
    }).ok,
    true
  );
  assert.equal(m1.status, 'pending_confirm');
  assert.equal(applyAction(state, p2Owner, 'duel:confirmScore', { matchId: m1.id }).ok, false);

  // p1 提出异议 -> 退回 live；再由 p1 报 9:5 并由 p2 确认完成
  assert.equal(applyAction(state, p1Owner, 'duel:disputeScore', { matchId: m1.id }).ok, true);
  assert.equal(m1.status, 'live');
  assert.equal(
    applyAction(state, p1Owner, 'duel:submitScore', {
      matchId: m1.id,
      score1: 9,
      score2: 5
    }).ok,
    true
  );
  assert.equal(applyAction(state, p2Owner, 'duel:confirmScore', { matchId: m1.id }).ok, true);
  assert.equal(m1.status, 'completed');
  assert.equal(m1.winnerId, m1.p1Id);

  // 完成第 1 轮第 2 场，验证推进第 2 轮不重复轮空
  assert.equal(
    applyAction(state, 'u_host', 'duel:submitScore', {
      matchId: m2.id,
      score1: 9,
      score2: 2
    }).ok,
    true
  );
  assert.equal(applyAction(state, 'u_host', 'duel:nextRound').ok, true);
  assert.equal(state.duel.currentRound, 2);

  const r2Bye = state.duel.matches.filter((m) => m.round === 2 && m.status === 'bye');
  assert.equal(r2Bye.length, 1);
  assert.notEqual(r2Bye[0].p1Id, r1Bye[0].p1Id, '第二轮不应让首轮已轮空的人再次轮空');

  // 第 2 轮测试撤销赛果后再重录，以及选手中途退赛自动 FF 判负
  const r2First = state.duel.matches.find((m) => m.round === 2 && m.status === 'live');
  assert.equal(
    applyAction(state, 'u_host', 'duel:submitScore', {
      matchId: r2First.id,
      score1: 9,
      score2: 7
    }).ok,
    true
  );
  assert.equal(applyAction(state, 'u_host', 'duel:revertMatch', { matchId: r2First.id }).ok, true);
  assert.equal(r2First.status, 'live'); // 舞台空闲立刻补回

  // 让 r2First.p1Id 中途退赛 -> r2First 自动判 r2First.p2Id 弃权胜出
  assert.equal(
    applyAction(state, 'u_host', 'duel:withdrawPlayer', {
      playerId: r2First.p1Id,
      withdrawn: true
    }).ok,
    true
  );
  assert.equal(r2First.status, 'completed');
  assert.equal(r2First.forfeit, true);
  assert.equal(r2First.winnerId, r2First.p2Id);

  // 结算第 2 轮剩余对局后进入结榜，验证第 3 轮不再为已退赛选手配对，并校验预言帝排名
  const r2Second = state.duel.matches.find((m) => m.round === 2 && m.status === 'live');
  assert.equal(
    applyAction(state, 'u_host', 'duel:submitScore', {
      matchId: r2Second.id,
      score1: 9,
      score2: 3
    }).ok,
    true
  );
  assert.equal(applyAction(state, 'u_host', 'duel:nextRound').ok, true);
  const r3Matches = state.duel.matches.filter((m) => m.round === 3);
  assert.equal(
    r3Matches.some((m) => m.p1Id === r2First.p1Id || m.p2Id === r2First.p1Id),
    false,
    '已退赛选手不应再出现在新轮次配对中'
  );

  // 提前封盘进入 summary，验证预言帝榜与趣味荣誉头衔完整性
  assert.equal(applyAction(state, 'u_host', 'duel:finish').ok, true);
  const finalPub = getPublicState(state);
  assert.equal(finalPub.phase, 'summary');
  assert.equal(finalPub.duel.completed, true);
  assert.ok(finalPub.duel.awards.length >= 2);
  for (const aw of finalPub.duel.awards) {
    assert.equal(typeof aw.playerName, 'string');
    assert.ok(aw.playerName.length > 0, `荣誉 ${aw.id} 缺少 playerName`);
    assert.equal(typeof aw.playerColor, 'string');
    assert.ok(aw.playerColor.length > 0, `荣誉 ${aw.id} 缺少 playerColor`);
  }
  const m2P1BetStats = finalPub.duel.pickemLeaderboard.find((b) => b.userId === m2PlayerOwner);
  const specBetStats = finalPub.duel.pickemLeaderboard.find((b) => b.userId === 'u_spec');
  assert.equal(m2P1BetStats.hits, 1);
  assert.equal(m2P1BetStats.accuracyPct, 100);
  assert.equal(specBetStats.hits, 0);
});
