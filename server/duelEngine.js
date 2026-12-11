const crypto = require('crypto');
const { sanitizeText, clampElo } = require('./security');

const MAX_PLAYERS_1V1 = 16;
const MAX_DUEL_STAGES = Math.floor(MAX_PLAYERS_1V1 / 2);
const DUEL_STAGE_COUNT = MAX_DUEL_STAGES;
const DUEL_MAX_ROUNDS = 7;
const DUEL_START_RATING = 1000;

const DUEL_PRESET_RULES = [
  'MR35 (先拿35分)',
  'AK·M4 步枪局 (MR35)',
  'AWP 单挑局 (MR35)',
  'MR16 (先拿16分)'
];

function getRecommendedSwissRounds(playerCount) {
  const count = Number(playerCount) || 0;
  if (count <= 2) return 1;
  return Math.max(1, Math.min(DUEL_MAX_ROUNDS, Math.ceil(Math.log2(count))));
}

function createEmptyDuel() {
  return {
    started: false,
    completed: false,
    startedAt: null,
    finishedAt: null,
    config: {
      ruleNote: DUEL_PRESET_RULES[0],
      totalRounds: 3,
      autoRounds: true,
      seedingMode: 'elo',
      allowPlayerReport: true,
      stageCount: DUEL_STAGE_COUNT,
      startRating: DUEL_START_RATING
    },
    currentRound: 0,
    participants: [],
    matches: [],
    nextMatchSeq: 1,
    nextCompletedSeq: 1,
    lastActivityAt: 0
  };
}

function ensureDuelState(state) {
  if (!state.duel || typeof state.duel !== 'object') {
    state.duel = createEmptyDuel();
  }
  if (!state.duel.config || typeof state.duel.config !== 'object') {
    state.duel.config = createEmptyDuel().config;
  }
  if (!Array.isArray(state.duel.participants)) state.duel.participants = [];
  if (!Array.isArray(state.duel.matches)) state.duel.matches = [];
  if (!Number.isInteger(state.duel.nextMatchSeq) || state.duel.nextMatchSeq < 1) {
    state.duel.nextMatchSeq = state.duel.matches.length + 1;
  }
  if (!Number.isInteger(state.duel.nextCompletedSeq) || state.duel.nextCompletedSeq < 1) {
    state.duel.nextCompletedSeq = 1;
  }
  return state.duel;
}

function parseDuelScore(raw) {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw >= 0 && raw <= 99 ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d{1,2}$/.test(trimmed)) return null;
    const val = Number.parseInt(trimmed, 10);
    return val >= 0 && val <= 99 ? val : null;
  }
  return null;
}

/**
 * 将房间最新的玩家档案（昵称、头像、认领归属）同步到单挑参赛快照中。
 */
function syncDuelParticipantProfiles(state) {
  const duel = ensureDuelState(state);
  if (!duel.started || !duel.participants.length) return;

  const playerById = new Map((state.players || []).map((p) => [p.id, p]));
  for (const part of duel.participants) {
    const latest = playerById.get(part.playerId);
    if (!latest) continue;
    part.name = latest.name;
    part.color = latest.color;
    part.avatarUrl = latest.avatarUrl || '';
    part.ownerUserId = latest.ownerUserId || null;
  }

  for (const m of duel.matches) {
    if (!m.bets || typeof m.bets !== 'object') continue;
    for (const bet of Object.values(m.bets)) {
      if (!bet || !bet.userId) continue;
      const p = (state.players || []).find((item) => item.ownerUserId === bet.userId);
      const sp = (state.spectators || []).find((item) => item.userId === bet.userId);
      const adm = (state.admins || []).find((item) => item.userId === bet.userId);
      if (p) {
        bet.voterName = p.name;
        bet.voterColor = p.color;
        bet.isSpectator = false;
      } else if (adm) {
        bet.voterName = adm.name;
        bet.voterColor = adm.color;
        bet.isSpectator = true;
      } else if (sp) {
        bet.voterName = sp.name;
        bet.voterColor = sp.color;
        bet.isSpectator = true;
      }
    }
  }
}

/**
 * 判断战绩池色调：胜多负少为 high，持平为 neutral，负多胜少为 low。
 */
function resolvePoolTone(wins, losses) {
  if (wins > losses) return 'high';
  if (wins < losses) return 'low';
  return 'neutral';
}

/**
 * 全量按轮次归档瑞士轮战绩池，并按完成顺序重算所有对局的单挑排位分变动、实时榜单与荣誉头衔。
 */
function recomputeDuelMetrics(state) {
  const duel = ensureDuelState(state);
  syncDuelParticipantProfiles(state);

  const baseStartRating = clampElo(duel.config?.startRating, DUEL_START_RATING);
  const statsMap = new Map();
  const opponentMap = new Map();
  const roundPreRecords = new Map();

  for (const part of duel.participants) {
    const seedElo = clampElo(part.seedElo ?? part.startRating, 2000);
    const seedRank = Number.isInteger(part.seedRank) ? part.seedRank : 1;
    const startRating = clampElo(part.startRating ?? baseStartRating, DUEL_START_RATING);
    part.seedElo = seedElo;
    part.startRating = startRating;

    statsMap.set(part.playerId, {
      playerId: part.playerId,
      name: part.name,
      color: part.color,
      avatarUrl: part.avatarUrl || '',
      ownerUserId: part.ownerUserId || null,
      seedElo,
      seedRank,
      startRating,
      rating: startRating,
      ratingDelta: 0,
      wins: 0,
      losses: 0,
      byes: 0,
      played: 0,
      roundsFor: 0,
      roundsAgainst: 0,
      roundDiff: 0,
      buchholz: 0,
      currentStreak: 0,
      maxWinStreak: 0,
      withdrawn: Boolean(part.withdrawn),
      withdrawnRound: part.withdrawnRound || null
    });
    opponentMap.set(part.playerId, new Set());
    roundPreRecords.set(part.playerId, { wins: 0, losses: 0 });
  }

  // 第一遍：按轮次顺序快照每场对局开打前的双方战绩池，构建 swissPools.rounds
  const roundNums = [...new Set(duel.matches.map((m) => m.round))].sort((a, b) => a - b);
  const swissRounds = [];

  for (const r of roundNums) {
    const roundMatches = duel.matches
      .filter((m) => m.round === r)
      .sort((a, b) => (a.orderInRound || 0) - (b.orderInRound || 0));

    const bucketMap = new Map();
    for (const m of roundMatches) {
      const r1 = roundPreRecords.get(m.p1Id) || { wins: 0, losses: 0 };
      const r2 = m.p2Id ? roundPreRecords.get(m.p2Id) || { wins: 0, losses: 0 } : null;

      m.p1RecordBefore = { wins: r1.wins, losses: r1.losses };
      m.p2RecordBefore = r2 ? { wins: r2.wins, losses: r2.losses } : null;

      let poolKey = `${r1.wins}-${r1.losses}`;
      let crossPool = false;
      let poolTone = resolvePoolTone(r1.wins, r1.losses);
      let maxWins = r1.wins;
      let minLosses = r1.losses;

      if (r2 && (r1.wins !== r2.wins || r1.losses !== r2.losses)) {
        crossPool = true;
        poolTone = 'mixed';
        const firstIsHigher = r1.wins > r2.wins || (r1.wins === r2.wins && r1.losses <= r2.losses);
        const top = firstIsHigher ? r1 : r2;
        const bot = firstIsHigher ? r2 : r1;
        poolKey = `${top.wins}-${top.losses} / ${bot.wins}-${bot.losses}`;
        maxWins = top.wins;
        minLosses = top.losses;
      }

      m.poolKey = poolKey;
      m.crossPool = crossPool;
      m.poolTone = poolTone;

      let bucket = bucketMap.get(poolKey);
      if (!bucket) {
        bucket = {
          key: poolKey,
          label: crossPool ? `${poolKey} 跨池` : `${poolKey} 池`,
          tone: poolTone,
          crossPool,
          maxWins,
          minLosses,
          matchIds: []
        };
        bucketMap.set(poolKey, bucket);
      }
      bucket.matchIds.push(m.id);
    }

    const sortedBuckets = [...bucketMap.values()]
      .sort((a, b) => {
        if (b.maxWins !== a.maxWins) return b.maxWins - a.maxWins;
        if (a.minLosses !== b.minLosses) return a.minLosses - b.minLosses;
        if (a.crossPool !== b.crossPool) return a.crossPool ? 1 : -1;
        return a.key.localeCompare(b.key);
      })
      .map(({ key, label, tone, crossPool, matchIds }) => ({
        key,
        label,
        tone,
        crossPool,
        matchIds
      }));

    swissRounds.push({
      round: r,
      buckets: sortedBuckets
    });

    // 本轮已完结对局更新累计战绩，供下一轮分池快照使用
    for (const m of roundMatches) {
      if (m.status === 'bye' && m.p1Id) {
        const rec = roundPreRecords.get(m.p1Id);
        if (rec) rec.wins += 1;
      } else if (m.status === 'completed' && m.winnerId) {
        const wRec = roundPreRecords.get(m.winnerId);
        if (wRec) wRec.wins += 1;
        const loserId = m.winnerId === m.p1Id ? m.p2Id : m.p1Id;
        const lRec = loserId ? roundPreRecords.get(loserId) : null;
        if (lRec) lRec.losses += 1;
      }
    }
  }

  // 非完结对局清理旧结算快照
  for (const m of duel.matches) {
    if (m.status !== 'completed' && m.status !== 'bye') {
      m.p1RatingBefore = null;
      m.p2RatingBefore = null;
      m.ratingDelta = 0;
      m.marginMultiplier = null;
    }
  }

  // 第二遍：按完成先后顺序重算实时排位分、连胜、净胜与爆冷纪录
  const settledMatches = duel.matches
    .filter((m) => m.status === 'completed' || m.status === 'bye')
    .sort((a, b) => {
      const seqA = Number.isInteger(a.completedSeq) ? a.completedSeq : Number.MAX_SAFE_INTEGER;
      const seqB = Number.isInteger(b.completedSeq) ? b.completedSeq : Number.MAX_SAFE_INTEGER;
      if (seqA !== seqB) return seqA - seqB;
      if (a.round !== b.round) return a.round - b.round;
      return (a.orderInRound || 0) - (b.orderInRound || 0);
    });

  let bestRatingUpset = null;
  let bestSeedUpset = null;
  let closestMatchCandidate = null;

  for (const m of settledMatches) {
    const s1 = statsMap.get(m.p1Id);
    const s2 = m.p2Id ? statsMap.get(m.p2Id) : null;

    if (m.status === 'bye' || !s2) {
      if (s1) {
        m.p1RatingBefore = s1.rating;
        m.p2RatingBefore = null;
        m.ratingDelta = 0;
        m.marginMultiplier = null;
        s1.wins += 1;
        s1.byes += 1;
        s1.played += 1;
        s1.currentStreak = s1.currentStreak > 0 ? s1.currentStreak + 1 : 1;
        if (s1.currentStreak > s1.maxWinStreak) {
          s1.maxWinStreak = s1.currentStreak;
        }
      }
      continue;
    }

    if (!s1 || !m.winnerId) continue;

    m.p1RatingBefore = s1.rating;
    m.p2RatingBefore = s2.rating;

    const winnerStats = m.winnerId === s1.playerId ? s1 : s2;
    const loserStats = m.winnerId === s1.playerId ? s2 : s1;

    const rW = winnerStats.rating;
    const rL = loserStats.rating;
    const expectedWin = 1 / (1 + Math.pow(10, (rL - rW) / 400));

    let marginMultiplier = 0.85;
    if (!m.forfeit) {
      const sc1 = Number(m.score1) || 0;
      const sc2 = Number(m.score2) || 0;
      const maxScore = Math.max(sc1, sc2, 1);
      const marginRatio = Math.abs(sc1 - sc2) / maxScore;
      marginMultiplier = Math.round((0.75 + 0.75 * marginRatio) * 100) / 100;

      s1.roundsFor += sc1;
      s1.roundsAgainst += sc2;
      s2.roundsFor += sc2;
      s2.roundsAgainst += sc1;

      const scoreGap = Math.abs(sc1 - sc2);
      const totalRounds = sc1 + sc2;
      if (
        !closestMatchCandidate ||
        scoreGap < closestMatchCandidate.scoreGap ||
        (scoreGap === closestMatchCandidate.scoreGap && totalRounds > closestMatchCandidate.totalRounds)
      ) {
        closestMatchCandidate = {
          match: m,
          scoreGap,
          totalRounds,
          s1,
          s2
        };
      }
    }

    const rawDelta = Math.round(32 * (1 - expectedWin) * marginMultiplier);
    const delta = Math.max(4, Math.min(60, rawDelta));

    m.marginMultiplier = marginMultiplier;
    m.ratingDelta = delta;

    // 爆冷判定：优先按实时排位分倒挂（rL > rW），首轮同分阶段兼顾 5E 种子分倒挂
    const ratingUpsetGap = rL - rW;
    if (ratingUpsetGap > 0) {
      if (
        !bestRatingUpset ||
        ratingUpsetGap > bestRatingUpset.gap ||
        (ratingUpsetGap === bestRatingUpset.gap && delta > bestRatingUpset.delta)
      ) {
        bestRatingUpset = {
          kind: 'rating',
          winnerStats,
          loserStats,
          gap: ratingUpsetGap,
          delta,
          match: m
        };
      }
    }

    const seedUpsetGap = loserStats.seedElo - winnerStats.seedElo;
    if (seedUpsetGap > 0) {
      if (
        !bestSeedUpset ||
        seedUpsetGap > bestSeedUpset.gap ||
        (seedUpsetGap === bestSeedUpset.gap && delta > bestSeedUpset.delta)
      ) {
        bestSeedUpset = {
          kind: 'seed',
          winnerStats,
          loserStats,
          gap: seedUpsetGap,
          delta,
          match: m
        };
      }
    }

    winnerStats.rating += delta;
    loserStats.rating = Math.max(100, loserStats.rating - delta);

    winnerStats.wins += 1;
    loserStats.losses += 1;
    winnerStats.played += 1;
    loserStats.played += 1;

    winnerStats.currentStreak = winnerStats.currentStreak > 0 ? winnerStats.currentStreak + 1 : 1;
    if (winnerStats.currentStreak > winnerStats.maxWinStreak) {
      winnerStats.maxWinStreak = winnerStats.currentStreak;
    }
    loserStats.currentStreak = loserStats.currentStreak < 0 ? loserStats.currentStreak - 1 : -1;

    opponentMap.get(s1.playerId)?.add(s2.playerId);
    opponentMap.get(s2.playerId)?.add(s1.playerId);
  }

  for (const st of statsMap.values()) {
    st.ratingDelta = st.rating - st.startRating;
    st.roundDiff = st.roundsFor - st.roundsAgainst;
    let bh = 0;
    const opps = opponentMap.get(st.playerId);
    if (opps) {
      for (const oppId of opps) {
        const oppStats = statsMap.get(oppId);
        if (oppStats) bh += oppStats.wins;
      }
    }
    st.buchholz = bh;
  }

  const standings = [...statsMap.values()].sort((a, b) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.roundDiff !== a.roundDiff) return b.roundDiff - a.roundDiff;
    if (b.buchholz !== a.buchholz) return b.buchholz - a.buchholz;
    if (b.rating !== a.rating) return b.rating - a.rating;
    if (b.roundsFor !== a.roundsFor) return b.roundsFor - a.roundsFor;
    if (b.seedElo !== a.seedElo) return b.seedElo - a.seedElo;
    return a.name.localeCompare(b.name);
  });

  standings.forEach((st, idx) => {
    st.rank = idx + 1;
  });

  // 当前全员实时战绩桶（用于池子图顶部总览与快捷追踪）
  const currentBucketMap = new Map();
  for (const st of standings) {
    const key = `${st.wins}-${st.losses}`;
    let b = currentBucketMap.get(key);
    if (!b) {
      b = {
        key,
        wins: st.wins,
        losses: st.losses,
        tone: resolvePoolTone(st.wins, st.losses),
        playerIds: []
      };
      currentBucketMap.set(key, b);
    }
    b.playerIds.push(st.playerId);
  }
  const currentBuckets = [...currentBucketMap.values()].sort((a, b) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    return a.losses - b.losses;
  });

  const bestUpset = bestRatingUpset || bestSeedUpset;

  // 趣味荣誉头衔
  const awards = [];
  const hasRealResults = settledMatches.some((m) => m.status === 'completed');
  if (standings.length > 0 && hasRealResults) {
    const king = standings[0];
    if (king.wins > 0) {
      awards.push({
        id: 'king',
        title: '单挑王',
        subtitle: '排位总榜第 1 名',
        playerId: king.playerId,
        playerName: king.name,
        playerColor: king.color,
        metric: `${king.wins}胜${king.losses}负 · ${king.rating} 分`
      });
    }

    if (bestUpset) {
      awards.push({
        id: 'upsetKing',
        title: '爆冷之王',
        subtitle: `下克上击败 ${bestUpset.loserStats.name}`,
        playerId: bestUpset.winnerStats.playerId,
        playerName: bestUpset.winnerStats.name,
        playerColor: bestUpset.winnerStats.color,
        metric:
          bestUpset.kind === 'rating'
            ? `逆袭 +${bestUpset.gap} 分差 (+${bestUpset.delta})`
            : `逆袭 5E 种子 +${bestUpset.gap} 分差 (+${bestUpset.delta})`
      });
    }

    const streakLeader = [...standings].sort(
      (a, b) => b.maxWinStreak - a.maxWinStreak || b.wins - a.wins
    )[0];
    if (streakLeader && streakLeader.maxWinStreak >= 2) {
      awards.push({
        id: 'streakKing',
        title: '连胜战神',
        subtitle: '本场最长连胜纪录',
        playerId: streakLeader.playerId,
        playerName: streakLeader.name,
        playerColor: streakLeader.color,
        metric: `${streakLeader.maxWinStreak} 连胜`
      });
    }

    const domLeader = [...standings].sort(
      (a, b) => b.roundDiff - a.roundDiff || b.roundsFor - a.roundsFor
    )[0];
    if (domLeader && domLeader.roundDiff > 0) {
      awards.push({
        id: 'dominator',
        title: '净胜杀神',
        subtitle: '累计净胜回合全场最高',
        playerId: domLeader.playerId,
        playerName: domLeader.name,
        playerColor: domLeader.color,
        metric: `+${domLeader.roundDiff} 净胜回合`
      });
    }

    if (closestMatchCandidate) {
      const { s1, s2, match } = closestMatchCandidate;
      awards.push({
        id: 'closestMatch',
        title: '最焦灼对决',
        subtitle: `${s1.name} vs ${s2.name}（第 ${match.round} 轮）`,
        playerId: match.winnerId,
        playerName: `${s1.name} ${match.score1}:${match.score2} ${s2.name}`,
        playerColor: match.winnerId === s1.playerId ? s1.color : s2.color,
        metric: `分差仅 ${closestMatchCandidate.scoreGap} 分`
      });
    }
  }

  // 单挑版 Pick'Em 预言帝统计
  const bettorMap = new Map();
  for (const m of duel.matches) {
    if (!m.bets || typeof m.bets !== 'object') continue;
    for (const bet of Object.values(m.bets)) {
      if (!bet || !bet.userId) continue;
      let rec = bettorMap.get(bet.userId);
      if (!rec) {
        rec = {
          userId: bet.userId,
          voterName: bet.voterName || 'Player',
          voterColor: bet.voterColor || '#e6b800',
          isSpectator: Boolean(bet.isSpectator),
          totalBets: 0,
          settledBets: 0,
          hits: 0,
          misses: 0,
          accuracyPct: 0
        };
        bettorMap.set(bet.userId, rec);
      }
      rec.totalBets += 1;
      if (m.status === 'completed' && m.winnerId) {
        rec.settledBets += 1;
        if (bet.pickPlayerId === m.winnerId) rec.hits += 1;
        else rec.misses += 1;
      }
    }
  }

  const pickemLeaderboard = [...bettorMap.values()]
    .map((item) => ({
      ...item,
      accuracyPct:
        item.settledBets > 0 ? Math.round((item.hits / item.settledBets) * 100) : 0
    }))
    .sort((a, b) => {
      if (b.hits !== a.hits) return b.hits - a.hits;
      if (b.accuracyPct !== a.accuracyPct) return b.accuracyPct - a.accuracyPct;
      if (b.totalBets !== a.totalBets) return b.totalBets - a.totalBets;
      return a.voterName.localeCompare(b.voterName);
    });

  return {
    standings,
    awards,
    pickemLeaderboard,
    opponentMap,
    swissPools: {
      rounds: swissRounds,
      currentBuckets
    }
  };
}

/**
 * 动态计算当前轮所需舞台上限，并将本轮全部无冲突非轮空对局一次性同步投入进行中。
 */
function fillOpenStages(duel) {
  const currentRoundMatches = duel.matches.filter((m) => m.round === duel.currentRound);
  const roundPairCount = currentRoundMatches.filter((m) => m.p1Id && m.p2Id).length;
  const maxAssigned = currentRoundMatches.reduce(
    (max, m) => (Number.isInteger(m.stage) && m.stage > max ? m.stage : max),
    0
  );
  const stageCount = Math.min(MAX_DUEL_STAGES, Math.max(roundPairCount, maxAssigned, 1));
  if (duel.config && typeof duel.config === 'object') {
    duel.config.stageCount = stageCount;
  }

  const occupiedStages = new Set();
  const busyPlayers = new Set();

  for (const m of currentRoundMatches) {
    if (m.status === 'live' || m.status === 'pending_confirm') {
      if (m.stage >= 1 && m.stage <= stageCount) {
        occupiedStages.add(m.stage);
      }
      if (m.p1Id) busyPlayers.add(m.p1Id);
      if (m.p2Id) busyPlayers.add(m.p2Id);
    }
  }

  const freeStages = [];
  for (let st = 1; st <= stageCount; st += 1) {
    if (!occupiedStages.has(st)) freeStages.push(st);
  }
  if (!freeStages.length) return [];

  const queued = currentRoundMatches
    .filter((m) => m.status === 'queued' && m.p1Id && m.p2Id)
    .sort((a, b) => (a.orderInRound || 0) - (b.orderInRound || 0));

  const promoted = [];
  for (const stageNum of freeStages) {
    const candidate = queued.find(
      (m) => m.status === 'queued' && !busyPlayers.has(m.p1Id) && !busyPlayers.has(m.p2Id)
    );
    if (!candidate) break;
    candidate.stage = stageNum;
    candidate.status = 'live';
    if (!candidate.startedAt) candidate.startedAt = Date.now();
    busyPlayers.add(candidate.p1Id);
    busyPlayers.add(candidate.p2Id);
    promoted.push(candidate);
  }

  return promoted;
}

/**
 * 生成尽量不重复交手且排名相近的瑞士轮对阵。
 */
function pairSwissPlayers(orderedIds, historyPairs) {
  const pairs = [];
  const used = new Array(orderedIds.length).fill(false);

  const hasPlayed = (a, b) => historyPairs.has(`${a}::${b}`) || historyPairs.has(`${b}::${a}`);

  function backtrack(firstIdx) {
    while (firstIdx < orderedIds.length && used[firstIdx]) {
      firstIdx += 1;
    }
    if (firstIdx >= orderedIds.length) return true;

    used[firstIdx] = true;
    const pA = orderedIds[firstIdx];

    // 第一趟优先找未交手对手
    for (let j = firstIdx + 1; j < orderedIds.length; j += 1) {
      if (used[j]) continue;
      const pB = orderedIds[j];
      if (hasPlayed(pA, pB)) continue;
      used[j] = true;
      pairs.push([pA, pB]);
      if (backtrack(firstIdx + 1)) return true;
      pairs.pop();
      used[j] = false;
    }

    used[firstIdx] = false;
    return false;
  }

  if (backtrack(0)) {
    return pairs;
  }

  // 若轮次接近饱和无法 100% 避免重赛，退化为最少重赛贪心匹配
  const rem = [...orderedIds];
  const fallback = [];
  while (rem.length >= 2) {
    const pA = rem.shift();
    let pickIdx = rem.findIndex((pB) => !hasPlayed(pA, pB));
    if (pickIdx < 0) pickIdx = 0;
    const [pB] = rem.splice(pickIdx, 1);
    fallback.push([pA, pB]);
  }
  return fallback;
}

function generateSwissRoundMatches(state) {
  const duel = ensureDuelState(state);
  const nextRound = duel.currentRound + 1;
  duel.currentRound = nextRound;

  const { standings } = recomputeDuelMetrics(state);
  const activeStandings = standings.filter((st) => !st.withdrawn);

  const historyPairs = new Set();
  const byeCountByPlayer = new Map();
  for (const m of duel.matches) {
    if (m.status === 'bye' && m.p1Id) {
      byeCountByPlayer.set(m.p1Id, (byeCountByPlayer.get(m.p1Id) || 0) + 1);
    } else if (m.p1Id && m.p2Id) {
      historyPairs.add(`${m.p1Id}::${m.p2Id}`);
      historyPairs.add(`${m.p2Id}::${m.p1Id}`);
    }
  }

  let orderedIds = activeStandings.map((st) => st.playerId);

  if (nextRound === 1) {
    if (duel.config.seedingMode === 'random') {
      const shuffled = [...orderedIds];
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = crypto.randomInt(0, i + 1);
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      orderedIds = shuffled;
    } else {
      // 按 5E ELO 种子降序折半交叉配对，使强手首轮错峰
      const byElo = [...duel.participants]
        .filter((p) => !p.withdrawn)
        .sort(
          (a, b) =>
            (b.seedElo ?? b.startRating) - (a.seedElo ?? a.startRating) ||
            a.name.localeCompare(b.name)
        )
        .map((p) => p.playerId);
      orderedIds = byElo;
    }
  }

  let byePlayerId = null;
  if (orderedIds.length % 2 === 1) {
    // 奇数优先从末位往上选未轮空过的选手授予 BYE
    let byeIdx = orderedIds.length - 1;
    for (let i = orderedIds.length - 1; i >= 0; i -= 1) {
      if ((byeCountByPlayer.get(orderedIds[i]) || 0) === 0) {
        byeIdx = i;
        break;
      }
    }
    byePlayerId = orderedIds.splice(byeIdx, 1)[0];
  }

  let pairs = [];
  if (nextRound === 1 && duel.config.seedingMode === 'elo') {
    const half = orderedIds.length / 2;
    for (let i = 0; i < half; i += 1) {
      pairs.push([orderedIds[i], orderedIds[i + half]]);
    }
  } else {
    pairs = pairSwissPlayers(orderedIds, historyPairs);
  }

  let orderInRound = 1;
  for (const [p1Id, p2Id] of pairs) {
    duel.matches.push({
      id: `dm_${duel.nextMatchSeq++}`,
      round: nextRound,
      orderInRound: orderInRound++,
      stage: null,
      status: 'queued',
      p1Id,
      p2Id,
      score1: null,
      score2: null,
      winnerId: null,
      forfeit: false,
      forfeitReason: '',
      pendingReport: null,
      p1RatingBefore: null,
      p2RatingBefore: null,
      ratingDelta: 0,
      marginMultiplier: null,
      completedSeq: null,
      startedAt: null,
      completedAt: null,
      bets: Object.create(null)
    });
  }

  if (byePlayerId) {
    duel.matches.push({
      id: `dm_${duel.nextMatchSeq++}`,
      round: nextRound,
      orderInRound: orderInRound++,
      stage: null,
      status: 'bye',
      p1Id: byePlayerId,
      p2Id: null,
      score1: null,
      score2: null,
      winnerId: byePlayerId,
      forfeit: false,
      forfeitReason: '本轮奇数轮空自动胜出',
      pendingReport: null,
      p1RatingBefore: null,
      p2RatingBefore: null,
      ratingDelta: 0,
      marginMultiplier: null,
      completedSeq: duel.nextCompletedSeq++,
      startedAt: Date.now(),
      completedAt: Date.now(),
      bets: Object.create(null)
    });
  }

  fillOpenStages(duel);
  duel.lastActivityAt = Date.now();
}

function getParticipantName(duel, playerId) {
  const part = duel.participants.find((p) => p.playerId === playerId);
  return part ? part.name : playerId;
}

function resolveParticipantByUser(state, userId) {
  if (!userId) return null;
  const duel = ensureDuelState(state);
  const ownedPlayer = (state.players || []).find((p) => p.ownerUserId === userId);
  if (ownedPlayer) {
    return duel.participants.find((p) => p.playerId === ownedPlayer.id) || null;
  }
  return duel.participants.find((p) => p.ownerUserId === userId) || null;
}

function completeDuelMatch(duel, match, { score1, score2, winnerId, forfeit = false, forfeitReason = '' }) {
  match.score1 = score1;
  match.score2 = score2;
  match.winnerId = winnerId;
  match.forfeit = Boolean(forfeit);
  match.forfeitReason = forfeit ? sanitizeText(forfeitReason, 60) : '';
  match.pendingReport = null;
  match.status = 'completed';
  if (!Number.isInteger(match.completedSeq)) {
    match.completedSeq = duel.nextCompletedSeq++;
  }
  match.completedAt = Date.now();
}

function applyDuelAction(state, actorUserId, type, safePayload = {}, helpers = {}) {
  const {
    isAdmin = false,
    isHost = false,
    force = false,
    resolveRoomMemberProfile,
    appendAuditLog,
    resolveActorDisplayName
  } = helpers;

  const duel = ensureDuelState(state);
  const frozen = Boolean(state.adminControl?.frozen);

  switch (type) {
    case 'duel:updateConfig': {
      if (!isHost) return { ok: false, message: '仅房主或管理员可调整单挑配置' };
      if (duel.started) return { ok: false, message: '单挑排位赛已开启，无法修改开赛配置' };

      if (safePayload.ruleNote !== undefined) {
        const cleanRule = sanitizeText(safePayload.ruleNote, 48);
        duel.config.ruleNote = cleanRule || DUEL_PRESET_RULES[0];
      }
      if (safePayload.seedingMode !== undefined) {
        duel.config.seedingMode = safePayload.seedingMode === 'random' ? 'random' : 'elo';
      }
      if (safePayload.allowPlayerReport !== undefined) {
        duel.config.allowPlayerReport = Boolean(safePayload.allowPlayerReport);
      }
      if (safePayload.autoRounds !== undefined) {
        duel.config.autoRounds = Boolean(safePayload.autoRounds);
        if (duel.config.autoRounds) {
          const maxPossible = Math.max(1, Math.min(DUEL_MAX_ROUNDS, state.players.length - 1 || 1));
          duel.config.totalRounds = Math.min(maxPossible, getRecommendedSwissRounds(state.players.length));
        }
      }
      if (safePayload.totalRounds !== undefined) {
        const parsed = Number.parseInt(String(safePayload.totalRounds), 10);
        if (Number.isNaN(parsed) || parsed < 1 || parsed > DUEL_MAX_ROUNDS) {
          return { ok: false, message: `瑞士轮总轮数需为 1~${DUEL_MAX_ROUNDS} 轮` };
        }
        duel.config.totalRounds = parsed;
        if (safePayload.autoRounds === undefined) {
          duel.config.autoRounds = false;
        }
      }

      state.version += 1;
      return { ok: true };
    }

    case 'duel:start': {
      if (!isHost) return { ok: false, message: '仅房主或管理员可开启 1v1 单挑排位赛' };
      if (state.room.seriesFormat !== '1V1') {
        return { ok: false, message: '请先将房间赛制切换为 1V1 单挑' };
      }
      if (state.players.length < 2 || state.players.length > MAX_PLAYERS_1V1) {
        return {
          ok: false,
          message: `1v1 单挑排位需要 2~${MAX_PLAYERS_1V1} 名参赛选手（当前 ${state.players.length} 人）`
        };
      }

      const maxPossibleRounds = Math.max(1, Math.min(DUEL_MAX_ROUNDS, state.players.length - 1));
      const desiredRounds = duel.config.autoRounds
        ? getRecommendedSwissRounds(state.players.length)
        : Math.max(1, Math.min(DUEL_MAX_ROUNDS, Number(duel.config.totalRounds) || 3));
      const finalRounds = Math.min(maxPossibleRounds, desiredRounds);

      // 计算初始 5E ELO 种子序号（1..N），全体排位起始分统一从 DUEL_START_RATING (1000) 起步
      const seedSorted = [...state.players].sort(
        (a, b) => clampElo(b.elo, 2000) - clampElo(a.elo, 2000) || a.name.localeCompare(b.name)
      );
      const seedRankById = new Map(seedSorted.map((p, idx) => [p.id, idx + 1]));

      state.duel = {
        ...createEmptyDuel(),
        started: true,
        completed: false,
        startedAt: Date.now(),
        config: {
          ruleNote: duel.config.ruleNote || DUEL_PRESET_RULES[0],
          totalRounds: finalRounds,
          autoRounds: Boolean(duel.config.autoRounds),
          seedingMode: duel.config.seedingMode === 'random' ? 'random' : 'elo',
          allowPlayerReport: Boolean(duel.config.allowPlayerReport),
          stageCount: Math.max(1, Math.min(MAX_DUEL_STAGES, Math.floor(state.players.length / 2))),
          startRating: DUEL_START_RATING
        },
        currentRound: 0,
        participants: state.players.map((p) => ({
          playerId: p.id,
          ownerUserId: p.ownerUserId || null,
          name: p.name,
          color: p.color,
          avatarUrl: p.avatarUrl || '',
          seedElo: clampElo(p.elo, 2000),
          seedRank: seedRankById.get(p.id) || 1,
          startRating: DUEL_START_RATING,
          withdrawn: false,
          withdrawnRound: null
        })),
        matches: [],
        nextMatchSeq: 1,
        nextCompletedSeq: 1,
        lastActivityAt: Date.now()
      };

      generateSwissRoundMatches(state);
      state.phase = 'duel';
      state.version += 1;

      if (isAdmin && !force && appendAuditLog && resolveActorDisplayName) {
        appendAuditLog(
          state,
          actorUserId,
          resolveActorDisplayName(state, actorUserId),
          '开启 1v1 排位赛',
          `${state.players.length} 人参赛 · ${state.duel.config.ruleNote} · 统一起始 ${DUEL_START_RATING} 分 · 共 ${finalRounds} 轮`
        );
      }

      return {
        ok: true,
        notice: `1v1 单挑排位赛开启！${state.players.length} 名选手 · ${state.duel.config.ruleNote} · 统一起始 ${DUEL_START_RATING} 分`,
        sideEffects: { stopTimer: true }
      };
    }

    case 'duel:submitScore': {
      if (!duel.started) return { ok: false, message: '1v1 单挑排位赛尚未开启' };
      const match = duel.matches.find((m) => m.id === String(safePayload.matchId || ''));
      if (!match) return { ok: false, message: '未找到目标对局' };
      if (match.status !== 'live' && match.status !== 'pending_confirm') {
        return { ok: false, message: '仅进行中的舞台对局可以提交比分' };
      }

      const score1 = parseDuelScore(safePayload.score1);
      const score2 = parseDuelScore(safePayload.score2);
      if (score1 === null || score2 === null) {
        return { ok: false, message: '双方得分需为 0~99 的整数' };
      }
      if (score1 === score2) {
        return { ok: false, message: '单挑必须分出胜负，不能提交平局比分' };
      }

      const winnerId = score1 > score2 ? match.p1Id : match.p2Id;

      if (isHost) {
        completeDuelMatch(duel, match, { score1, score2, winnerId });
        fillOpenStages(duel);
        duel.lastActivityAt = Date.now();
        recomputeDuelMetrics(state);
        state.version += 1;
        return {
          ok: true,
          notice: `STAGE ${match.stage || '-'} 赛果已确认：${getParticipantName(duel, match.p1Id)} ${score1}:${score2} ${getParticipantName(duel, match.p2Id)}（+${match.ratingDelta} 分）`
        };
      }

      if (!force && frozen) {
        return { ok: false, message: '裁判已冻结比赛流程，暂不可自助报分' };
      }
      if (!duel.config.allowPlayerReport) {
        return { ok: false, message: '当前房间仅允许房主或裁判录入单挑比分' };
      }

      const myPart = resolveParticipantByUser(state, actorUserId);
      if (!myPart || (myPart.playerId !== match.p1Id && myPart.playerId !== match.p2Id)) {
        return { ok: false, message: '仅本场对阵选手本人可自助提交比分' };
      }

      match.status = 'pending_confirm';
      match.pendingReport = {
        score1,
        score2,
        reportedByPlayerId: myPart.playerId,
        reportedByName: myPart.name,
        reportedAt: Date.now()
      };
      duel.lastActivityAt = Date.now();
      state.version += 1;
      return {
        ok: true,
        notice: `${myPart.name} 提交了比分 ${score1}:${score2}，等待对手或房主确认`
      };
    }

    case 'duel:confirmScore': {
      if (!duel.started) return { ok: false, message: '1v1 单挑排位赛尚未开启' };
      const match = duel.matches.find((m) => m.id === String(safePayload.matchId || ''));
      if (!match || match.status !== 'pending_confirm' || !match.pendingReport) {
        return { ok: false, message: '当前没有待确认的比分申报' };
      }

      const pending = match.pendingReport;
      if (!isHost) {
        if (!force && frozen) {
          return { ok: false, message: '裁判已冻结比赛流程，暂不可确认比分' };
        }
        const myPart = resolveParticipantByUser(state, actorUserId);
        if (!myPart || (myPart.playerId !== match.p1Id && myPart.playerId !== match.p2Id)) {
          return { ok: false, message: '仅对手本人或房主可确认该比分' };
        }
        if (myPart.playerId === pending.reportedByPlayerId) {
          return { ok: false, message: '请等待对手或房主核对并确认你提交的比分' };
        }
      }

      const winnerId = pending.score1 > pending.score2 ? match.p1Id : match.p2Id;
      completeDuelMatch(duel, match, {
        score1: pending.score1,
        score2: pending.score2,
        winnerId
      });
      fillOpenStages(duel);
      duel.lastActivityAt = Date.now();
      recomputeDuelMetrics(state);
      state.version += 1;
      return {
        ok: true,
        notice: `赛果已确认：${getParticipantName(duel, match.p1Id)} ${match.score1}:${match.score2} ${getParticipantName(duel, match.p2Id)}（±${match.ratingDelta} 分）`
      };
    }

    case 'duel:disputeScore': {
      if (!duel.started) return { ok: false, message: '1v1 单挑排位赛尚未开启' };
      const match = duel.matches.find((m) => m.id === String(safePayload.matchId || ''));
      if (!match || match.status !== 'pending_confirm') {
        return { ok: false, message: '当前场次无待确认比分' };
      }
      if (!isHost) {
        const myPart = resolveParticipantByUser(state, actorUserId);
        if (!myPart || (myPart.playerId !== match.p1Id && myPart.playerId !== match.p2Id)) {
          return { ok: false, message: '仅本场选手或房主可退回待确认比分' };
        }
      }

      match.status = 'live';
      match.pendingReport = null;
      duel.lastActivityAt = Date.now();
      state.version += 1;
      return {
        ok: true,
        notice: `STAGE ${match.stage || '-'} 比分核对已退回，请重新输入或由房主仲裁`
      };
    }

    case 'duel:forfeit': {
      if (!isHost) return { ok: false, message: '仅房主或管理员可执行弃权判负' };
      if (!duel.started) return { ok: false, message: '1v1 单挑排位赛尚未开启' };
      const match = duel.matches.find((m) => m.id === String(safePayload.matchId || ''));
      if (!match) return { ok: false, message: '未找到目标对局' };
      if (match.status !== 'live' && match.status !== 'queued' && match.status !== 'pending_confirm') {
        return { ok: false, message: '仅未完赛的对局可执行弃权判负' };
      }
      const winnerId = String(safePayload.winnerId || '');
      if (winnerId !== match.p1Id && winnerId !== match.p2Id) {
        return { ok: false, message: '请指定本场对局的有效胜者' };
      }

      completeDuelMatch(duel, match, {
        score1: 0,
        score2: 0,
        winnerId,
        forfeit: true,
        forfeitReason: safePayload.reason || '对手弃权判负'
      });
      fillOpenStages(duel);
      duel.lastActivityAt = Date.now();
      recomputeDuelMetrics(state);
      state.version += 1;

      if (isAdmin && !force && appendAuditLog && resolveActorDisplayName) {
        appendAuditLog(
          state,
          actorUserId,
          resolveActorDisplayName(state, actorUserId),
          '单挑弃权判负',
          `第 ${match.round} 轮判 ${getParticipantName(duel, winnerId)} FF 胜出`
        );
      }

      return {
        ok: true,
        notice: `已判 ${getParticipantName(duel, winnerId)} 弃权胜出 (FF · ±${match.ratingDelta} 分)`
      };
    }

    case 'duel:editResult': {
      if (!isHost) return { ok: false, message: '仅房主或管理员可修改已录赛果' };
      if (!duel.started) return { ok: false, message: '1v1 单挑排位赛尚未开启' };
      const match = duel.matches.find((m) => m.id === String(safePayload.matchId || ''));
      if (!match || match.status !== 'completed') {
        return { ok: false, message: '仅已完赛的非轮空对局支持修改比分' };
      }
      const score1 = parseDuelScore(safePayload.score1);
      const score2 = parseDuelScore(safePayload.score2);
      if (score1 === null || score2 === null || score1 === score2) {
        return { ok: false, message: '请输入 0~99 且分出胜负的比分' };
      }

      match.score1 = score1;
      match.score2 = score2;
      match.winnerId = score1 > score2 ? match.p1Id : match.p2Id;
      match.forfeit = false;
      match.forfeitReason = '';
      match.completedAt = Date.now();
      duel.lastActivityAt = Date.now();
      recomputeDuelMetrics(state);
      state.version += 1;

      if (isAdmin && !force && appendAuditLog && resolveActorDisplayName) {
        appendAuditLog(
          state,
          actorUserId,
          resolveActorDisplayName(state, actorUserId),
          '修改单挑比分',
          `第 ${match.round} 轮 ${getParticipantName(duel, match.p1Id)} ${score1}:${score2} ${getParticipantName(duel, match.p2Id)}`
        );
      }

      return {
        ok: true,
        notice: `已改判比分并重算排位榜：${getParticipantName(duel, match.p1Id)} ${score1}:${score2} ${getParticipantName(duel, match.p2Id)}`
      };
    }

    case 'duel:revertMatch': {
      if (!isHost) return { ok: false, message: '仅房主或管理员可撤销赛果' };
      if (!duel.started) return { ok: false, message: '1v1 单挑排位赛尚未开启' };
      const match = duel.matches.find((m) => m.id === String(safePayload.matchId || ''));
      if (!match || match.status !== 'completed') {
        return { ok: false, message: '未找到可撤销的已完赛对局' };
      }
      if (match.round !== duel.currentRound) {
        return { ok: false, message: '仅支持撤销当前轮次对局，历史轮次请使用修改比分' };
      }

      match.status = 'queued';
      match.stage = null;
      match.score1 = null;
      match.score2 = null;
      match.winnerId = null;
      match.forfeit = false;
      match.forfeitReason = '';
      match.pendingReport = null;
      match.completedSeq = null;
      match.completedAt = null;
      match.p1RatingBefore = null;
      match.p2RatingBefore = null;
      match.ratingDelta = 0;
      match.marginMultiplier = null;

      fillOpenStages(duel);
      recomputeDuelMetrics(state);
      duel.lastActivityAt = Date.now();
      state.version += 1;
      return {
        ok: true,
        notice: `已撤销 ${getParticipantName(duel, match.p1Id)} vs ${getParticipantName(duel, match.p2Id)} 的赛果并重新开放本场录分`
      };
    }

    case 'duel:assignStage': {
      if (!isHost) return { ok: false, message: '仅房主或管理员可指派舞台' };
      const match = duel.matches.find((m) => m.id === String(safePayload.matchId || ''));
      const stage = Number.parseInt(String(safePayload.stage || ''), 10);
      if (!match || match.round !== duel.currentRound || match.status !== 'queued') {
        return { ok: false, message: '仅当前轮暂停/待开打队列中的对局可上台' };
      }
      if (!Number.isInteger(stage) || stage < 1 || stage > MAX_DUEL_STAGES) {
        return { ok: false, message: `舞台编号须为 1~${MAX_DUEL_STAGES}` };
      }

      const stageBusy = duel.matches.some(
        (m) =>
          m.round === duel.currentRound &&
          (m.status === 'live' || m.status === 'pending_confirm') &&
          m.stage === stage
      );
      if (stageBusy) {
        return { ok: false, message: `STAGE ${stage} 当前正在比赛中` };
      }

      const playerBusy = duel.matches.some(
        (m) =>
          m.round === duel.currentRound &&
          (m.status === 'live' || m.status === 'pending_confirm') &&
          (m.p1Id === match.p1Id ||
            m.p2Id === match.p1Id ||
            m.p1Id === match.p2Id ||
            m.p2Id === match.p2Id)
      );
      if (playerBusy) {
        return { ok: false, message: '该对局中有选手正在其他舞台比赛中，请等待其完赛' };
      }

      match.stage = stage;
      match.status = 'live';
      if (!match.startedAt) match.startedAt = Date.now();
      if (duel.config && stage > (duel.config.stageCount || 0)) {
        duel.config.stageCount = stage;
      }
      duel.lastActivityAt = Date.now();
      state.version += 1;
      return { ok: true };
    }

    case 'duel:unassignStage': {
      if (!isHost) return { ok: false, message: '仅房主或管理员可撤下舞台对局' };
      const match = duel.matches.find((m) => m.id === String(safePayload.matchId || ''));
      if (
        !match ||
        match.round !== duel.currentRound ||
        (match.status !== 'live' && match.status !== 'pending_confirm')
      ) {
        return { ok: false, message: '仅进行中的舞台对局可撤回暂停态' };
      }

      match.status = 'queued';
      match.stage = null;
      match.pendingReport = null;
      duel.lastActivityAt = Date.now();
      state.version += 1;
      return { ok: true };
    }

    case 'duel:nextRound': {
      if (!isHost) return { ok: false, message: '仅房主或管理员可生成下一轮' };
      if (!duel.started || duel.completed) {
        return { ok: false, message: '当前排位赛未开启或已结束结榜' };
      }
      const unfinished = duel.matches.some(
        (m) => m.round === duel.currentRound && m.status !== 'completed' && m.status !== 'bye'
      );
      if (unfinished) {
        return { ok: false, message: `第 ${duel.currentRound} 轮尚有未完赛对局，请先全部结算` };
      }
      const activeCount = duel.participants.filter((p) => !p.withdrawn).length;
      if (activeCount < 2) {
        return { ok: false, message: '活跃选手不足 2 人，无法继续生成下一轮' };
      }
      if (duel.currentRound >= DUEL_MAX_ROUNDS) {
        return { ok: false, message: `已达最大瑞士轮上限（${DUEL_MAX_ROUNDS} 轮）` };
      }
      if (duel.currentRound >= duel.config.totalRounds && !safePayload.extendRound) {
        return { ok: false, message: '已完成预设轮数，可直接封盘结榜或选择加赛一轮' };
      }
      if (safePayload.extendRound && duel.currentRound >= duel.config.totalRounds) {
        duel.config.totalRounds = duel.currentRound + 1;
      }

      generateSwissRoundMatches(state);
      const liveCount = duel.matches.filter(
        (m) => m.round === duel.currentRound && (m.status === 'live' || m.status === 'pending_confirm')
      ).length;
      state.phase = 'duel';
      state.version += 1;
      return {
        ok: true,
        notice: `第 ${duel.currentRound} 轮瑞士轮对阵已生成，本轮全部 ${liveCount} 场对局已同步开打！`
      };
    }

    case 'duel:finish': {
      if (!isHost) return { ok: false, message: '仅房主或管理员可结束排位赛' };
      if (!duel.started) return { ok: false, message: '1v1 单挑排位赛尚未开启' };
      duel.completed = true;
      duel.finishedAt = Date.now();
      duel.lastActivityAt = Date.now();
      state.phase = 'summary';
      state.version += 1;
      return { ok: true, notice: '1v1 单挑排位赛已封盘结榜！' };
    }

    case 'duel:reopen': {
      if (!isHost) return { ok: false, message: '仅房主或管理员可重开排位赛' };
      if (!duel.started) return { ok: false, message: '1v1 单挑排位赛尚未开启' };
      duel.completed = false;
      duel.finishedAt = null;
      duel.lastActivityAt = Date.now();
      state.phase = 'duel';
      state.version += 1;
      return { ok: true, notice: '已返回 1v1 瑞士轮赛场阶段' };
    }

    case 'duel:withdrawPlayer': {
      if (!isHost) return { ok: false, message: '仅房主或管理员可调整选手退赛状态' };
      if (!duel.started) return { ok: false, message: '1v1 单挑排位赛尚未开启' };
      const playerId = String(safePayload.playerId || '');
      const part = duel.participants.find((p) => p.playerId === playerId);
      if (!part) return { ok: false, message: '未找到目标参赛选手' };

      const nextWithdrawn =
        typeof safePayload.withdrawn === 'boolean' ? safePayload.withdrawn : !part.withdrawn;
      part.withdrawn = nextWithdrawn;
      part.withdrawnRound = nextWithdrawn ? duel.currentRound : null;

      if (nextWithdrawn) {
        const pendingMatches = duel.matches.filter(
          (m) =>
            m.round === duel.currentRound &&
            (m.status === 'live' || m.status === 'queued' || m.status === 'pending_confirm') &&
            (m.p1Id === playerId || m.p2Id === playerId)
        );
        for (const m of pendingMatches) {
          const oppId = m.p1Id === playerId ? m.p2Id : m.p1Id;
          if (oppId) {
            completeDuelMatch(duel, m, {
              score1: 0,
              score2: 0,
              winnerId: oppId,
              forfeit: true,
              forfeitReason: `${part.name} 中途退赛`
            });
          }
        }
        fillOpenStages(duel);
      }

      recomputeDuelMetrics(state);
      duel.lastActivityAt = Date.now();
      state.version += 1;

      if (isAdmin && !force && appendAuditLog && resolveActorDisplayName) {
        appendAuditLog(
          state,
          actorUserId,
          resolveActorDisplayName(state, actorUserId),
          nextWithdrawn ? '标记选手退赛' : '恢复选手参赛',
          `${part.name} ${nextWithdrawn ? '退出后续配对（保留历史战绩）' : '已恢复参赛'}`
        );
      }

      return {
        ok: true,
        notice: nextWithdrawn
          ? `${part.name} 已标记中途退赛（历史积分保留，后续轮次不再配对）`
          : `已恢复 ${part.name} 参与后续轮次配对`
      };
    }

    case 'duel:bet': {
      if (!duel.started || duel.completed) {
        return { ok: false, message: '仅在排位赛进行中可对舞台对局押注' };
      }
      if (!force && frozen) {
        return { ok: false, message: '裁判已冻结比赛流程，暂不可押注' };
      }
      const match = duel.matches.find((m) => m.id === String(safePayload.matchId || ''));
      if (!match || (match.status !== 'live' && match.status !== 'pending_confirm')) {
        return { ok: false, message: '仅可对正在舞台进行中的对局押注' };
      }

      const pickPlayerId = String(safePayload.pickPlayerId || '');
      if (pickPlayerId !== match.p1Id && pickPlayerId !== match.p2Id) {
        return { ok: false, message: '请选择本场对局的参赛选手' };
      }

      const profile = resolveRoomMemberProfile ? resolveRoomMemberProfile(state, actorUserId) : null;
      if (!profile) {
        return { ok: false, message: '仅房间成员可参与舞台押注' };
      }

      const myPart = resolveParticipantByUser(state, actorUserId);
      if (myPart && (myPart.playerId === match.p1Id || myPart.playerId === match.p2Id)) {
        return { ok: false, message: '不能对自己正在进行中的舞台对局押注' };
      }

      if (!match.bets || typeof match.bets !== 'object') {
        match.bets = Object.create(null);
      }
      match.bets[profile.userId] = {
        userId: profile.userId,
        voterName: profile.name,
        voterColor: profile.color,
        isSpectator: profile.isSpectator,
        pickPlayerId,
        updatedAt: Date.now()
      };
      duel.lastActivityAt = Date.now();
      state.version += 1;
      return { ok: true };
    }

    default:
      return { ok: false, message: '不支持的 1v1 单挑指令' };
  }
}

function buildPublicDuelState(state, onlineSet = new Set()) {
  const duel = ensureDuelState(state);
  const { standings, awards, pickemLeaderboard, swissPools } = recomputeDuelMetrics(state);

  const currentRoundMatches = duel.matches.filter((m) => m.round === duel.currentRound);
  const roundPairCount = currentRoundMatches.filter((m) => m.p1Id && m.p2Id).length;
  const maxAssignedStage = currentRoundMatches.reduce(
    (max, m) => (Number.isInteger(m.stage) && m.stage > max ? m.stage : max),
    0
  );
  const stageCount = duel.started
    ? Math.min(MAX_DUEL_STAGES, Math.max(1, roundPairCount, maxAssignedStage))
    : Math.min(MAX_DUEL_STAGES, Math.max(1, Math.floor((state.players?.length || 0) / 2)));
  const currentRoundDone =
    duel.started &&
    currentRoundMatches.length > 0 &&
    currentRoundMatches.every((m) => m.status === 'completed' || m.status === 'bye');

  const activeCount = duel.participants.filter((p) => !p.withdrawn).length;
  const canNextRound =
    duel.started &&
    !duel.completed &&
    currentRoundDone &&
    activeCount >= 2 &&
    duel.currentRound < duel.config.totalRounds &&
    duel.currentRound < DUEL_MAX_ROUNDS;

  const stages = [];
  for (let st = 1; st <= stageCount; st += 1) {
    const liveMatch =
      currentRoundMatches.find(
        (m) => (m.status === 'live' || m.status === 'pending_confirm') && m.stage === st
      ) || currentRoundMatches.find((m) => m.status === 'completed' && m.stage === st);
    stages.push({
      stage: st,
      matchId: liveMatch ? liveMatch.id : null
    });
  }

  return {
    started: Boolean(duel.started),
    completed: Boolean(duel.completed),
    startedAt: duel.startedAt || null,
    finishedAt: duel.finishedAt || null,
    config: {
      ruleNote: duel.config.ruleNote || DUEL_PRESET_RULES[0],
      totalRounds: Number(duel.config.totalRounds) || 3,
      autoRounds: Boolean(duel.config.autoRounds),
      seedingMode: duel.config.seedingMode === 'random' ? 'random' : 'elo',
      allowPlayerReport: Boolean(duel.config.allowPlayerReport),
      stageCount,
      startRating: clampElo(duel.config?.startRating, DUEL_START_RATING)
    },
    currentRound: duel.currentRound || 0,
    currentRoundDone,
    canNextRound,
    lastActivityAt: duel.lastActivityAt || 0,
    stages,
    swissPools,
    participants: duel.participants.map((p) => ({
      ...p,
      online: Boolean(p.ownerUserId && onlineSet.has(p.ownerUserId))
    })),
    matches: duel.matches.map((m) => ({
      id: m.id,
      round: m.round,
      orderInRound: m.orderInRound,
      stage: m.stage,
      status: m.status,
      p1Id: m.p1Id,
      p2Id: m.p2Id,
      score1: m.score1,
      score2: m.score2,
      winnerId: m.winnerId,
      forfeit: Boolean(m.forfeit),
      forfeitReason: m.forfeitReason || '',
      pendingReport: m.pendingReport ? { ...m.pendingReport } : null,
      p1RecordBefore: m.p1RecordBefore ? { ...m.p1RecordBefore } : null,
      p2RecordBefore: m.p2RecordBefore ? { ...m.p2RecordBefore } : null,
      poolKey: m.poolKey || '0-0',
      crossPool: Boolean(m.crossPool),
      poolTone: m.poolTone || 'neutral',
      p1RatingBefore: m.p1RatingBefore,
      p2RatingBefore: m.p2RatingBefore,
      ratingDelta: m.ratingDelta || 0,
      marginMultiplier: m.marginMultiplier,
      completedSeq: m.completedSeq,
      startedAt: m.startedAt,
      completedAt: m.completedAt,
      bets: Object.values(m.bets || {})
        .map((b) => ({ ...b }))
        .sort((a, b) => b.updatedAt - a.updatedAt)
    })),
    standings: standings.map((st) => ({
      ...st,
      online: Boolean(st.ownerUserId && onlineSet.has(st.ownerUserId))
    })),
    awards,
    pickemLeaderboard
  };
}

module.exports = {
  MAX_PLAYERS_1V1,
  MAX_DUEL_STAGES,
  DUEL_STAGE_COUNT,
  DUEL_MAX_ROUNDS,
  DUEL_START_RATING,
  DUEL_PRESET_RULES,
  getRecommendedSwissRounds,
  createEmptyDuel,
  ensureDuelState,
  syncDuelParticipantProfiles,
  recomputeDuelMetrics,
  fillOpenStages,
  generateSwissRoundMatches,
  applyDuelAction,
  buildPublicDuelState
};
