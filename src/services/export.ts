import {
  calcAvgElo,
  computeMvpTally,
  computePickemStats,
  computeSeriesSummary,
  evaluatePickemVote,
  getDeciderMapNum,
  getMapDescriptor,
  getPlayer,
  getSeriesFormat,
  getTeamName,
  resolvePickSides
} from '../constants/game';
import type { PublicRoomState } from '../types/match';

export function buildMatchAnnouncement(s: PublicRoomState): string {
  const formatLine = (id: string, idx: number) => {
    const p = getPlayer(s, id);
    if (!p) return `${idx === 0 ? '[C] ' : ''}待定玩家`;
    return `${idx === 0 ? '[C] ' : ''}${p.name}(${p.elo})`;
  };

  const teamAList = s.draft.teamA.map(formatLine).join(' / ');
  const teamBList = s.draft.teamB.map(formatLine).join(' / ');

  const banLines = s.veto.bans
    .map((b) => {
      const m = getMapDescriptor(b.mapId);
      return `${getTeamName(s, b.by)} BAN ${m ? m.name : b.mapId}`;
    })
    .join(' | ');

  const mapLines = s.veto.picks.map((p) => {
    const m = getMapDescriptor(p.mapId);
    const { ctTeamName, tTeamName } = resolvePickSides(p, s);
    const mapTitle = m ? `${m.name} (${m.cn})` : p.mapId;
    return `MAP ${p.mapNum}: ${mapTitle} [${getTeamName(s, p.pickedBy)} PICK] | CT: ${ctTeamName} vs T: ${tTeamName}`;
  });

  const deciderMapNum = getDeciderMapNum(s);
  if (s.veto.decider) {
    const dm = getMapDescriptor(s.veto.decider.mapId);
    let sideTxt = '拼刀决边';
    if (s.veto.decider.sideMode === 'A_CT') {
      sideTxt = `CT: ${getTeamName(s, 'A')} vs T: ${getTeamName(s, 'B')}`;
    } else if (s.veto.decider.sideMode === 'A_T') {
      sideTxt = `CT: ${getTeamName(s, 'B')} vs T: ${getTeamName(s, 'A')}`;
    }
    const dmTitle = dm ? `${dm.name} (${dm.cn})` : s.veto.decider.mapId;
    mapLines.push(`MAP ${deciderMapNum} (DECIDER): ${dmTitle} [${sideTxt}]`);
  }

  return [
    `【${s.room.title}】 ROOM #${s.roomId}`,
    '━━━━━━━━━━━━━━━━━━━━',
    `${s.room.teamAName} [AVG ${calcAvgElo(s, s.draft.teamA)}]: ${teamAList}`,
    `${s.room.teamBName} [AVG ${calcAvgElo(s, s.draft.teamB)}]: ${teamBList}`,
    '━━━━━━━━━━━━━━━━━━━━',
    ...mapLines,
    `BANS: ${banLines}`,
    '━━━━━━━━━━━━━━━━━━━━',
    'GLHF!'
  ].join('\n');
}

export function buildMatchExportJson(s: PublicRoomState): string {
  const sanitizeExportPlayer = (id: string) => {
    const p = getPlayer(s, id);
    if (!p) return null;
    return { name: p.name, elo: p.elo, role: p.role };
  };

  const seriesFormat = getSeriesFormat(s);
  const deciderMapNum = getDeciderMapNum(s);
  const vetoPayload = {
    format: seriesFormat,
    bans: s.veto.bans.map((b) => {
      const m = getMapDescriptor(b.mapId);
      return { map: m ? m.name : b.mapId, by: getTeamName(s, b.by) };
    }),
    maps: [
      ...s.veto.picks.map((p) => {
        const m = getMapDescriptor(p.mapId);
        const sides = resolvePickSides(p, s);
        return {
          mapNum: p.mapNum,
          map: m ? m.name : p.mapId,
          pickedBy: getTeamName(s, p.pickedBy),
          sidePicker: getTeamName(s, p.sidePicker),
          chosenSide: p.side,
          ctTeam: sides.ctTeamName,
          tTeam: sides.tTeamName
        };
      }),
      ...(s.veto.decider
        ? [
            {
              mapNum: deciderMapNum,
              map: getMapDescriptor(s.veto.decider.mapId)?.name || s.veto.decider.mapId,
              decider: true,
              sideMode: s.veto.decider.sideMode
            }
          ]
        : [])
    ]
  };

  const payload = {
    roomId: s.roomId,
    title: s.room.title,
    seriesFormat,
    exportedAt: new Date().toISOString(),
    teams: {
      A: {
        name: s.room.teamAName,
        avgElo: calcAvgElo(s, s.draft.teamA),
        players: s.draft.teamA.map(sanitizeExportPlayer).filter(Boolean)
      },
      B: {
        name: s.room.teamBName,
        avgElo: calcAvgElo(s, s.draft.teamB),
        players: s.draft.teamB.map(sanitizeExportPlayer).filter(Boolean)
      }
    },
    veto: vetoPayload,
    bo5Veto: vetoPayload
  };

  return JSON.stringify(payload, null, 2);
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 回退到传统复制方式
    }
  }

  const ta = document.createElement('textarea');
  ta.value = text;
  ta.className = 'sr-only-clipboard';
  document.body.appendChild(ta);
  ta.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    ta.remove();
  }
}

export function buildPostmatchReportText(s: PublicRoomState): string {
  const summary = computeSeriesSummary(s);
  const mvp = computeMvpTally(s);
  const pickemStats = computePickemStats(s, summary);
  const leaderSet = new Set(mvp.leaders.map((l) => l.player.id));

  const formatRosterMember = (id: string, idx: number) => {
    const p = getPlayer(s, id);
    if (!p) return `${idx === 0 ? '[C] ' : ''}待定玩家`;
    const mvpTag = leaderSet.has(p.id) ? ' [MVP]' : '';
    return `${idx === 0 ? '[C] ' : ''}${p.name}(${p.elo})${mvpTag}`;
  };

  const teamAList = s.draft.teamA.map(formatRosterMember).join(' / ');
  const teamBList = s.draft.teamB.map(formatRosterMember).join(' / ');
  const scoreHeader = summary.seriesWinner
    ? `FINAL SCORE: ${s.room.teamAName}  ${summary.winsA} : ${summary.winsB}  ${s.room.teamBName} (CHAMPION: ${getTeamName(s, summary.seriesWinner)})`
    : `LIVE SCORE: ${s.room.teamAName}  ${summary.winsA} : ${summary.winsB}  ${s.room.teamBName} (已录 ${summary.playedMaps} 图)`;

  const mapLines = summary.mapResults.map((item) => {
    const m = getMapDescriptor(item.mapId);
    const mapTitle = m ? `${m.name} (${m.cn})` : item.mapId;
    let roleDetail = 'DECIDER';
    if (item.pick) {
      const { ctTeamName, tTeamName } = resolvePickSides(item.pick, s);
      roleDetail = `${getTeamName(s, item.pick.pickedBy)} PICK · CT ${ctTeamName} / T ${tTeamName}`;
    } else if (item.decider) {
      roleDetail =
        item.decider.sideMode === 'KNIFE'
          ? 'DECIDER · 拼刀决边'
          : item.decider.sideMode === 'A_CT'
          ? `DECIDER · CT ${getTeamName(s, 'A')}`
          : `DECIDER · CT ${getTeamName(s, 'B')}`;
    }

    if (!item.score) {
      return `MAP ${item.mapNum}: ${mapTitle} [${roleDetail}] -> ${
        summary.seriesWinner ? '未进行' : '待录入'
      }`;
    }

    const winLabel = item.winner
      ? `${getTeamName(s, item.winner)} WIN`
      : 'DRAW';
    return `MAP ${item.mapNum}: ${mapTitle} [${roleDetail}] -> ${item.score.scoreA} : ${item.score.scoreB} (${winLabel})`;
  });

  const sortedCandidates = [...mvp.candidates].sort(
    (a, b) => b.votes - a.votes || b.player.elo - a.player.elo
  );
  const topCandidates = sortedCandidates
    .filter((c) => c.votes > 0)
    .slice(0, 3)
    .map((c) => `${c.player.name} ${c.votes}票(${c.pct}%)`)
    .join(' | ');

  const mvpLine =
    mvp.totalVotes === 0
      ? 'MVP 投票: 暂无投票'
      : `MVP 荣誉 (${mvp.totalVotes} 票): ${mvp.leaders
          .map((l) => `${l.player.name} [${getTeamName(s, l.team)}] (${l.votes}票 · ${l.pct}%)`)
          .join(' / ')}${topCandidates ? `\n票数前列: ${topCandidates}` : ''}`;

  const exactWinners = s.pickem.votes
    .filter((v) => evaluatePickemVote(v, summary) === 'EXACT')
    .map((v) => `${v.voterName}(${v.seriesScore})`);
  const hitWinners = s.pickem.votes
    .filter((v) => evaluatePickemVote(v, summary) === 'HIT')
    .map((v) => v.voterName);

  const pickemLines = [
    `Pick'Em 竞猜: 共 ${pickemStats.totalVotes} 票 (观战席 ${pickemStats.spectatorTotal} 票) | ${s.room.teamAName} ${pickemStats.teamAPct}% vs ${s.room.teamBName} ${pickemStats.teamBPct}%`
  ];
  if (summary.seriesWinner && pickemStats.totalVotes > 0) {
    pickemLines.push(
      `竞猜验票: 精准命中 ${pickemStats.exactCount} 人${
        exactWinners.length ? ` [${exactWinners.join(', ')}]` : ''
      } · 猜中胜方 ${pickemStats.hitCount} 人${
        hitWinners.length ? ` [${hitWinners.join(', ')}]` : ''
      }`
    );
  }

  return [
    `【${s.room.title} · 赛后战报】 ROOM #${s.roomId}`,
    scoreHeader,
    `总回合对比: ${s.room.teamAName} ${summary.totalRoundsA} : ${summary.totalRoundsB} ${s.room.teamBName}`,
    '━━━━━━━━━━━━━━━━━━━━',
    `${s.room.teamAName} [AVG ${calcAvgElo(s, s.draft.teamA)}]: ${teamAList}`,
    `${s.room.teamBName} [AVG ${calcAvgElo(s, s.draft.teamB)}]: ${teamBList}`,
    '━━━━━━━━━━━━━━━━━━━━',
    ...mapLines,
    '━━━━━━━━━━━━━━━━━━━━',
    mvpLine,
    ...pickemLines,
    '━━━━━━━━━━━━━━━━━━━━',
    'GGWP!'
  ].join('\n');
}

export function buildPostmatchExportJson(s: PublicRoomState): string {
  const basePayload = JSON.parse(buildMatchExportJson(s));
  const summary = computeSeriesSummary(s);
  const mvp = computeMvpTally(s);
  const pickemStats = computePickemStats(s, summary);

  const rankings = [...mvp.candidates]
    .sort((a, b) => b.votes - a.votes || b.player.elo - a.player.elo)
    .map((c) => ({
      playerId: c.player.id,
      name: c.player.name,
      team: getTeamName(s, c.team),
      role: c.player.role,
      elo: c.player.elo,
      votes: c.votes,
      pct: c.pct
    }));

  const payload = {
    ...basePayload,
    seriesResult: {
      winsA: summary.winsA,
      winsB: summary.winsB,
      totalRoundsA: summary.totalRoundsA,
      totalRoundsB: summary.totalRoundsB,
      playedMaps: summary.playedMaps,
      seriesWinner: summary.seriesWinner,
      seriesWinnerName: summary.seriesWinner ? getTeamName(s, summary.seriesWinner) : null,
      winningScoreLabel: summary.winningScoreLabel,
      finishedAt: s.postmatch.finishedAt,
      maps: summary.mapResults.map((item) => {
        const m = getMapDescriptor(item.mapId);
        return {
          mapNum: item.mapNum,
          mapId: item.mapId,
          map: m ? m.name : item.mapId,
          isDecider: item.isDecider,
          scoreA: item.score?.scoreA ?? null,
          scoreB: item.score?.scoreB ?? null,
          winner: item.winner,
          winnerName: item.winner ? getTeamName(s, item.winner) : null
        };
      })
    },
    mvp: {
      votingOpen: s.postmatch.mvpVotingOpen,
      totalVotes: mvp.totalVotes,
      leaders: mvp.leaders.map((l) => ({
        playerId: l.player.id,
        name: l.player.name,
        team: getTeamName(s, l.team),
        votes: l.votes,
        pct: l.pct
      })),
      rankings
    },
    pickem: {
      locked: s.pickem.locked,
      spectatorOnly: s.pickem.spectatorOnly,
      totalVotes: pickemStats.totalVotes,
      spectatorVotes: pickemStats.spectatorTotal,
      teamAVotes: pickemStats.teamAVotes,
      teamBVotes: pickemStats.teamBVotes,
      votes: s.pickem.votes.map((v) => ({
        voterName: v.voterName,
        isSpectator: v.isSpectator,
        winner: v.winner,
        winnerName: getTeamName(s, v.winner),
        seriesScore: v.seriesScore,
        outcome: evaluatePickemVote(v, summary),
        updatedAt: v.updatedAt
      }))
    }
  };

  return JSON.stringify(payload, null, 2);
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = 'application/json;charset=utf-8'
): boolean {
  const safeName =
    String(filename || 'cs2-match-report.json')
      .replace(/[^A-Za-z0-9._-]/g, '_')
      .slice(0, 80) || 'cs2-match-report.json';

  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = safeName;
    link.className = 'sr-only-clipboard';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
