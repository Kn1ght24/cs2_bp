import { calcAvgElo, getMapDescriptor, getPlayer, getTeamName, resolvePickSides } from '../constants/game';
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

  if (s.veto.decider) {
    const dm = getMapDescriptor(s.veto.decider.mapId);
    let sideTxt = '拼刀决边';
    if (s.veto.decider.sideMode === 'A_CT') {
      sideTxt = `CT: ${getTeamName(s, 'A')} vs T: ${getTeamName(s, 'B')}`;
    } else if (s.veto.decider.sideMode === 'A_T') {
      sideTxt = `CT: ${getTeamName(s, 'B')} vs T: ${getTeamName(s, 'A')}`;
    }
    const dmTitle = dm ? `${dm.name} (${dm.cn})` : s.veto.decider.mapId;
    mapLines.push(`MAP 5 (DECIDER): ${dmTitle} [${sideTxt}]`);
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

  const payload = {
    roomId: s.roomId,
    title: s.room.title,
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
    bo5Veto: {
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
                mapNum: 5,
                map: getMapDescriptor(s.veto.decider.mapId)?.name || s.veto.decider.mapId,
                decider: true,
                sideMode: s.veto.decider.sideMode
              }
            ]
          : [])
      ]
    }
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
