const test = require('node:test');
const assert = require('node:assert/strict');

const { createApp } = require('../server/index');
const { resolveAdminKey, verifyAdminKey, sanitizeInviteToken } = require('../server/security');
const {
  createRoomState,
  joinOrReconnectUser,
  applyAction,
  getPublicState
} = require('../server/matchEngine');

class TestHttpClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
    this.csrfToken = '';
  }

  _storeCookies(headers) {
    const rawList = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
    for (const raw of rawList) {
      const pair = raw.split(';')[0];
      const eq = pair.indexOf('=');
      if (eq > 0) {
        const name = pair.slice(0, eq).trim();
        const val = pair.slice(eq + 1).trim();
        if (!val) this.cookies.delete(name);
        else this.cookies.set(name, val);
      }
    }
  }

  cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  async request(path, { method = 'GET', body, csrf = true } = {}) {
    const headers = {};
    const cookieStr = this.cookieHeader();
    if (cookieStr) headers.Cookie = cookieStr;
    if (csrf && method !== 'GET' && this.csrfToken) {
      headers['X-CSRF-Token'] = this.csrfToken;
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    this._storeCookies(res.headers);
    const data = await res.json().catch(() => null);
    if (data && typeof data.csrfToken === 'string') {
      this.csrfToken = data.csrfToken;
    }
    return { status: res.status, headers: res.headers, data };
  }
}

class TestSocketClient {
  constructor(wsUrl, cookieHeader = '') {
    this.wsUrl = wsUrl;
    this.cookieHeader = cookieHeader;
    this.ws = null;
    this.nextAckId = 1;
    this.pendingAcks = new Map();
    this.states = [];
    this.stateWaiters = [];
    this.kickedEvents = [];
    this.kickWaiters = [];
    this.closedPromise = null;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const options = this.cookieHeader ? { headers: { Cookie: this.cookieHeader } } : undefined;
      const ws = new WebSocket(this.wsUrl, options);
      this.ws = ws;
      let settled = false;

      this.closedPromise = new Promise((resClosed) => {
        ws.addEventListener('close', () => resClosed());
      });

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Socket handshake timeout'));
        }
      }, 4000);

      ws.addEventListener('message', (evt) => {
        const msg = String(evt.data || '');
        if (msg === '2') {
          ws.send('3');
          return;
        }
        if (msg.startsWith('0')) {
          ws.send('40');
          return;
        }
        if (msg.startsWith('40')) {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve();
          }
          return;
        }
        if (msg.startsWith('44')) {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(new Error(msg.slice(2) || 'Socket auth rejected'));
          }
          return;
        }
        if (msg.startsWith('43')) {
          const bracketIdx = msg.indexOf('[');
          if (bracketIdx > 2) {
            const ackId = Number(msg.slice(2, bracketIdx));
            const resolver = this.pendingAcks.get(ackId);
            if (resolver) {
              this.pendingAcks.delete(ackId);
              const parsed = JSON.parse(msg.slice(bracketIdx));
              resolver(parsed[0]);
            }
          }
          return;
        }
        if (msg.startsWith('42')) {
          const [eventName, payload] = JSON.parse(msg.slice(2));
          if (eventName === 'room:state' && payload) {
            this.states.push(payload);
            const remaining = [];
            for (const waiter of this.stateWaiters) {
              if (waiter.predicate(payload)) {
                clearTimeout(waiter.timer);
                waiter.resolve(payload);
              } else {
                remaining.push(waiter);
              }
            }
            this.stateWaiters = remaining;
          } else if (eventName === 'room:kicked' && payload) {
            this.kickedEvents.push(payload);
            for (const w of this.kickWaiters) {
              clearTimeout(w.timer);
              w.resolve(payload);
            }
            this.kickWaiters = [];
          }
        }
      });

      ws.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('WebSocket error'));
        }
      });
    });
  }

  latestState() {
    return this.states.length ? this.states[this.states.length - 1] : null;
  }

  waitForState(predicate, timeoutMs = 4000) {
    const latest = this.latestState();
    if (latest && predicate(latest)) return Promise.resolve(latest);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.stateWaiters = this.stateWaiters.filter((w) => w.resolve !== resolve);
        reject(new Error('Timed out waiting for room:state'));
      }, timeoutMs);
      this.stateWaiters.push({ predicate, resolve, timer });
    });
  }

  waitForKicked(timeoutMs = 4000) {
    if (this.kickedEvents.length) return Promise.resolve(this.kickedEvents[0]);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.kickWaiters = this.kickWaiters.filter((w) => w.resolve !== resolve);
        reject(new Error('Timed out waiting for room:kicked'));
      }, timeoutMs);
      this.kickWaiters.push({ resolve, timer });
    });
  }

  emitAction(type, payload = {}) {
    const ackId = this.nextAckId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingAcks.delete(ackId);
        reject(new Error(`Action ${type} ack timeout`));
      }, 4000);
      this.pendingAcks.set(ackId, (res) => {
        clearTimeout(timer);
        resolve(res);
      });
      this.ws.send(`42${ackId}${JSON.stringify(['room:action', { type, payload }])}`);
    });
  }

  close() {
    for (const w of this.stateWaiters) clearTimeout(w.timer);
    for (const w of this.kickWaiters) clearTimeout(w.timer);
    this.stateWaiters = [];
    this.kickWaiters = [];
    this.pendingAcks.clear();
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      this.ws.close();
    }
  }
}

test('安全基线：resolveAdminKey、verifyAdminKey 与 sanitizeInviteToken', () => {
  const prodWarnings = [];
  const prodLogger = { warn: (m) => prodWarnings.push(m), info: () => {} };
  assert.equal(
    resolveAdminKey({ env: { NODE_ENV: 'production', ADMIN_KEY: '' }, logger: prodLogger }),
    null
  );
  assert.equal(
    resolveAdminKey({
      env: { NODE_ENV: 'production', ADMIN_KEY: 'replace_with_a_strong_admin_key' },
      logger: prodLogger
    }),
    null
  );
  assert.equal(
    resolveAdminKey({ env: { NODE_ENV: 'production', ADMIN_KEY: 'too_short' }, logger: prodLogger }),
    null
  );
  assert.equal(prodWarnings.length, 3);

  const validProd = 'super_secure_admin_key_2026_prod';
  assert.equal(
    resolveAdminKey({ env: { NODE_ENV: 'production', ADMIN_KEY: validProd }, logger: prodLogger }),
    validProd
  );

  const devGenerated = resolveAdminKey({ env: { NODE_ENV: 'test', ADMIN_KEY: '' } });
  assert.ok(typeof devGenerated === 'string' && devGenerated.startsWith('cs2adm_') && devGenerated.length >= 28);

  assert.equal(verifyAdminKey('super_secure_admin_key_2026_prod', validProd), true);
  assert.equal(verifyAdminKey('  super_secure_admin_key_2026_prod  ', validProd), true);
  assert.equal(verifyAdminKey('wrong-key', validProd), false);
  assert.equal(verifyAdminKey('', validProd), false);
  assert.equal(verifyAdminKey(validProd, null), false);

  assert.equal(sanitizeInviteToken('AbCdEf123456_xyz-9'), 'AbCdEf123456_xyz-9');
  assert.equal(sanitizeInviteToken('short'), '');
  assert.equal(sanitizeInviteToken('<script>alert(1)</script>'), '');
});

test('引擎级管理员控制：独立裁判席、赛中热替补、热移交队长、精准回滚、改判与越权拦截', () => {
  // 1. 管理员以独立裁判席创建房间，不占 10 人坑
  const state = createRoomState({
    roomId: 'ADMIN-01',
    hostUser: { userId: 'u_admin', nickname: 'RefAdmin', avatarColor: '#a855f7', avatarUrl: '' },
    isAdmin: true,
    joinAsReferee: true
  });
  assert.equal(state.players.length, 0);
  assert.equal(state.admins.length, 1);

  // 普通用户加入后占用普通席位并被指定为房主/队员
  joinOrReconnectUser(state, { userId: 'u_p1', nickname: 'HostUser', avatarColor: '#e6b800', avatarUrl: '' });
  joinOrReconnectUser(state, { userId: 'u_p2', nickname: 'CapBUser', avatarColor: '#4ea1f3', avatarUrl: '' });
  assert.equal(applyAction(state, 'u_admin', 'admin:transferHost', { targetUserId: 'u_p1' }).ok, true);
  assert.equal(state.hostUserId, 'u_p1');

  // 普通房主 u_p1 与队员 u_p2 均不得执行任何 admin:* 指令
  assert.equal(applyAction(state, 'u_p1', 'admin:toggleFreeze', { frozen: true }).ok, false);
  assert.equal(applyAction(state, 'u_p1', 'admin:toggleRoomLock', { locked: true }).ok, false);
  assert.equal(applyAction(state, 'u_p2', 'admin:setBanner', { message: 'hacked' }).ok, false);

  // 裁判席一键下场参战再退回裁判席
  assert.equal(applyAction(state, 'u_admin', 'admin:toggleSeat').ok, true);
  assert.equal(state.players.length, 3);
  assert.equal(applyAction(state, 'u_admin', 'admin:toggleSeat').ok, true);
  assert.equal(state.players.length, 2);

  // 补齐 10 人并来一名观战席替补
  assert.equal(applyAction(state, 'u_admin', 'player:fillDemo').ok, true);
  assert.equal(state.players.length, 10);
  joinOrReconnectUser(state, { userId: 'u_sub', nickname: 'SuperSub', avatarColor: '#22c55e', avatarUrl: '' });
  assert.equal(state.spectators.length, 1);

  // 开始选人，测试选人指定步回滚、互换队员与仅重开选人
  assert.equal(applyAction(state, 'u_admin', 'draft:start').ok, true);
  assert.equal(applyAction(state, 'u_admin', 'admin:setTimer', { seconds: 60 }).ok, true);
  assert.equal(state.draft.timerSec, 60);

  for (let i = 0; i < 4; i += 1) {
    const picked = state.players.find(
      (p) => !state.draft.teamA.includes(p.id) && !state.draft.teamB.includes(p.id)
    );
    assert.equal(applyAction(state, 'u_admin', 'draft:pick', { playerId: picked.id }).ok, true);
  }
  assert.equal(state.draft.stepIndex, 4);

  // 回滚至第 2 手（保留前 1 手）
  assert.equal(applyAction(state, 'u_admin', 'admin:draftRollback', { stepIndex: 1 }).ok, true);
  assert.equal(state.draft.stepIndex, 1);

  // 自动完成选人，互换 A/B 两队第 2 号队员
  assert.equal(applyAction(state, 'u_admin', 'draft:autoComplete').ok, true);
  const aSecond = state.draft.teamA[1];
  const bSecond = state.draft.teamB[1];
  assert.equal(applyAction(state, 'u_admin', 'admin:draftSwapPlayers', { playerAId: aSecond, playerBId: bSecond }).ok, true);
  assert.equal(state.draft.teamA[1], bSecond);
  assert.equal(state.draft.teamB[1], aSecond);

  // 赛中热移交队长袖标（不清空选人结果）
  const newCapA = state.draft.teamA[2];
  assert.equal(applyAction(state, 'u_admin', 'admin:setCaptain', { slot: 'A', playerId: newCapA }).ok, true);
  assert.equal(state.captains.A, newCapA);
  assert.equal(state.draft.completed, true);
  assert.equal(state.draft.teamA[0], newCapA);

  // 走完 BO5 Veto 后测试赛中热替补、单图改判、换图（无重复）与仅重开 BP
  assert.equal(applyAction(state, 'u_admin', 'veto:start').ok, true);
  const maps = state.activeMapIds;
  for (let i = 0; i < 6; i += 1) {
    assert.equal(applyAction(state, 'u_admin', 'veto:map', { mapId: maps[i] }).ok, true);
    if (i >= 2) assert.equal(applyAction(state, 'u_admin', 'veto:side', { side: 'CT' }).ok, true);
  }
  assert.equal(state.veto.completed, true);

  // 赛中热替补：用观战席 SuperSub 顶替 u_p2
  const p2Slot = state.players.find((p) => p.ownerUserId === 'u_p2');
  assert.equal(
    applyAction(state, 'u_admin', 'admin:substitutePlayer', {
      playerId: p2Slot.id,
      spectatorUserId: 'u_sub'
    }).ok,
    true
  );
  assert.equal(p2Slot.ownerUserId, 'u_sub');
  assert.equal(p2Slot.name, 'SuperSub');
  assert.equal(state.veto.completed, true);
  assert.equal(state.spectators.some((s) => s.userId === 'u_p2'), true);

  // 改判 MAP 1 选边为 T
  assert.equal(applyAction(state, 'u_admin', 'admin:vetoOverrideSide', { mapNum: 1, side: 'T' }).ok, true);
  assert.equal(state.veto.picks[0].side, 'T');

  // 将 MAP 1 替换为原本处于 Decider 的第 7 张图，两者应安全互换，7 张图无重
  const oldMap1 = state.veto.picks[0].mapId;
  const oldDecider = state.veto.decider.mapId;
  assert.equal(
    applyAction(state, 'u_admin', 'admin:vetoReplaceMap', {
      targetType: 'PICK',
      targetIndex: 0,
      newMapId: oldDecider
    }).ok,
    true
  );
  assert.equal(state.veto.picks[0].mapId, oldDecider);
  assert.equal(state.veto.decider.mapId, oldMap1);
  const allFinalMaps = [
    ...state.veto.bans.map((b) => b.mapId),
    ...state.veto.picks.map((p) => p.mapId),
    state.veto.decider.mapId
  ];
  assert.equal(new Set(allFinalMaps).size, 7);

  // BP 精准回滚到第 2 步
  assert.equal(applyAction(state, 'u_admin', 'admin:vetoRollback', { stepIndex: 2 }).ok, true);
  assert.equal(state.veto.stepIndex, 2);
  assert.equal(state.veto.completed, false);

  // 仅重开 BP 保留 5v5 阵容
  assert.equal(applyAction(state, 'u_admin', 'admin:resetVetoOnly').ok, true);
  assert.equal(state.draft.completed, true);
  assert.equal(state.veto.started, true);
  assert.equal(state.veto.stepIndex, 0);

  // 仅重开选人保留 10 人与双队长
  assert.equal(applyAction(state, 'u_admin', 'admin:resetDraftOnly').ok, true);
  assert.equal(state.phase, 'draft');
  assert.equal(state.players.length, 10);
  assert.equal(state.draft.stepIndex, 0);
  assert.equal(state.veto.started, false);

  const pub = getPublicState(state, ['u_admin']);
  assert.ok(pub.auditLog.length >= 8);
});

test('管理员边界与新特性协同：禁止改他人 ELO、6 人观众席上限、BP 倒计时调控及 BO3 干涉', () => {
  const state = createRoomState({
    roomId: 'ADMIN-BO3',
    hostUser: { userId: 'u_admin', nickname: 'RefAdmin', avatarColor: '#a855f7', avatarUrl: '' },
    isAdmin: true,
    joinAsReferee: true
  });
  joinOrReconnectUser(state, { userId: 'u_p1', nickname: 'PlayerOne', avatarColor: '#e6b800', avatarUrl: '', elo: 2333 });
  const p1 = state.players[0];

  // 即便是超级管理员也不得修改他人已认领槽位的 ELO
  assert.equal(applyAction(state, 'u_admin', 'player:edit', { playerId: p1.id, elo: 1500 }).ok, false);
  assert.equal(p1.elo, 2333);

  // 补满 10 人 + 6 观众后，管理员调人去观众席须受 6 人上限保护
  assert.equal(applyAction(state, 'u_admin', 'player:fillDemo').ok, true);
  for (let i = 1; i <= 6; i += 1) {
    joinOrReconnectUser(state, { userId: `u_sp_${i}`, nickname: `Sp${i}`, avatarColor: '#22c55e', avatarUrl: '' });
  }
  assert.equal(applyAction(state, 'u_admin', 'admin:moveToSpectator', { playerId: p1.id }).ok, false);

  // 切换 BO3，走完选人与 BO3 BP，验证 admin:setTimer(veto) 与 admin:vetoOverrideSide(1..2)
  assert.equal(applyAction(state, 'u_admin', 'room:updateMeta', { seriesFormat: 'BO3' }).ok, true);
  assert.equal(applyAction(state, 'u_admin', 'draft:autoComplete').ok, true);
  assert.equal(applyAction(state, 'u_admin', 'veto:start').ok, true);

  assert.equal(applyAction(state, 'u_admin', 'admin:setTimer', { scope: 'veto', seconds: 45 }).ok, true);
  assert.equal(state.veto.timerSec, 45);

  const maps = state.activeMapIds;
  assert.equal(applyAction(state, 'u_admin', 'veto:map', { mapId: maps[0] }).ok, true);
  assert.equal(applyAction(state, 'u_admin', 'veto:map', { mapId: maps[1] }).ok, true);
  assert.equal(applyAction(state, 'u_admin', 'veto:map', { mapId: maps[2] }).ok, true);
  assert.equal(applyAction(state, 'u_admin', 'veto:side', { side: 'CT' }).ok, true);
  assert.equal(applyAction(state, 'u_admin', 'veto:map', { mapId: maps[3] }).ok, true);
  assert.equal(applyAction(state, 'u_admin', 'veto:side', { side: 'T' }).ok, true);
  assert.equal(applyAction(state, 'u_admin', 'veto:map', { mapId: maps[4] }).ok, true);
  assert.equal(applyAction(state, 'u_admin', 'veto:map', { mapId: maps[5] }).ok, true);
  assert.equal(state.veto.completed, true);

  // BO3 仅允许改判 1~2 图，图 3 为 Decider 应被拒绝
  assert.equal(applyAction(state, 'u_admin', 'admin:vetoOverrideSide', { mapNum: 2, side: 'CT' }).ok, true);
  assert.equal(applyAction(state, 'u_admin', 'admin:vetoOverrideSide', { mapNum: 3, side: 'CT' }).ok, false);
});

test('全链路 HTTP + WebSocket 集成验证：密钥防爆破、免密空降、房内提权、强踢断连封禁、冻结拦截与全局解散房间', async (t) => {
  const adminKey = 'test_super_admin_key_9876543210';
  const appCtx = createApp({
    nodeEnv: 'test',
    cookieSecure: false,
    adminKey,
    enterRateLimitMax: 50,
    adminRateLimitMax: 4
  });

  await new Promise((resolve) => appCtx.server.listen(0, '127.0.0.1', resolve));
  const { port } = appCtx.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`;

  const sockets = [];
  t.after(async () => {
    for (const s of sockets) s.close();
    await appCtx.close();
  });

  // 1. 普通房主建房 + 普通玩家加入并连 Socket
  const hostClient = new TestHttpClient(baseUrl);
  const hostMe = await hostClient.request('/api/me');
  assert.equal(hostMe.data.adminEnabled, true);
  assert.equal(hostMe.data.isAdmin, false);

  const createRes = await hostClient.request('/api/room/enter', {
    method: 'POST',
    body: { roomId: 'ADM-ROOM', password: 'roompass1', nickname: 'NormalHost' }
  });
  assert.equal(createRes.status, 200);

  const p2Client = new TestHttpClient(baseUrl);
  await p2Client.request('/api/me');
  const p2Enter = await p2Client.request('/api/room/enter', {
    method: 'POST',
    body: { roomId: 'ADM-ROOM', password: 'roompass1', nickname: 'CapBPlayer' }
  });
  assert.equal(p2Enter.status, 200);

  const obsClient = new TestHttpClient(baseUrl);
  await obsClient.request('/api/me');
  await obsClient.request('/api/room/enter', {
    method: 'POST',
    body: { roomId: 'ADM-ROOM', password: 'roompass1', nickname: 'ObsCanPromote' }
  });

  const hostSock = new TestSocketClient(wsUrl, hostClient.cookieHeader());
  const p2Sock = new TestSocketClient(wsUrl, p2Client.cookieHeader());
  const obsSock = new TestSocketClient(wsUrl, obsClient.cookieHeader());
  sockets.push(hostSock, p2Sock, obsSock);
  await Promise.all([hostSock.connect(), p2Sock.connect(), obsSock.connect()]);

  // 2. 错误管理员密钥被拒 403
  const bruteClient = new TestHttpClient(baseUrl);
  await bruteClient.request('/api/me');
  const failAuth = await bruteClient.request('/api/admin/auth', {
    method: 'POST',
    body: { adminKey: 'wrong_key_0' }
  });
  assert.equal(failAuth.status, 403);

  // 3. 另一名外部管理员免房间密码直接空降 ADM-ROOM（以独立裁判席入座）
  const superAdmin = new TestHttpClient(baseUrl);
  await superAdmin.request('/api/me');
  const airDrop = await superAdmin.request('/api/room/enter', {
    method: 'POST',
    body: {
      roomId: 'ADM-ROOM',
      password: '',
      nickname: 'HeadReferee',
      adminKey,
      joinAsReferee: true
    }
  });
  assert.equal(airDrop.status, 200);
  assert.equal(airDrop.data.isAdmin, true);
  assert.equal(airDrop.data.role, 'admin');
  assert.equal(airDrop.data.state.players.length, 3);
  assert.equal(airDrop.data.state.admins.length, 1);

  const adminSock = new TestSocketClient(wsUrl, superAdmin.cookieHeader());
  sockets.push(adminSock);
  await adminSock.connect();

  // 4. 房内已连接普通玩家通过 /api/admin/auth 实时提权，无需重连 Socket 即可立即执行 admin 指令
  assert.equal((await obsSock.emitAction('admin:setBanner', { message: 'denied' })).ok, false);
  const promoteRes = await obsClient.request('/api/admin/auth', {
    method: 'POST',
    body: { adminKey }
  });
  assert.equal(promoteRes.status, 200);
  assert.equal(promoteRes.data.isAdmin, true);

  const bannerAck = await obsSock.emitAction('admin:setBanner', { message: '等待重连暂停中' });
  assert.equal(bannerAck.ok, true);
  await hostSock.waitForState((s) => s.adminControl.refereeBanner === '等待重连暂停中');

  // 降权后立即失去 admin 权限
  const demoteRes = await obsClient.request('/api/admin/logout', { method: 'POST', body: {} });
  assert.equal(demoteRes.status, 200);
  assert.equal((await obsSock.emitAction('admin:setBanner', { message: 'again' })).ok, false);

  // 5. 房间锁 + 定向免密直通邀请 + 重置密码
  assert.equal((await adminSock.emitAction('admin:toggleRoomLock', { locked: true })).ok, true);
  const stranger = new TestHttpClient(baseUrl);
  await stranger.request('/api/me');
  const blockedByLock = await stranger.request('/api/room/enter', {
    method: 'POST',
    body: { roomId: 'ADM-ROOM', password: 'roompass1', nickname: 'Stranger' }
  });
  assert.equal(blockedByLock.status, 403);

  const inviteRes = await superAdmin.request('/api/admin/room/invite', {
    method: 'POST',
    body: { ttlMinutes: 10, maxUses: 1 }
  });
  assert.equal(inviteRes.status, 200);
  assert.ok(inviteRes.data.token);

  const invitedEnter = await stranger.request('/api/room/enter', {
    method: 'POST',
    body: {
      roomId: 'ADM-ROOM',
      password: '',
      nickname: 'InvitedStar',
      inviteToken: inviteRes.data.token
    }
  });
  assert.equal(invitedEnter.status, 200);

  // 邀请用尽后再次尝试被拒绝
  const reusedInvite = await stranger.request('/api/room/enter', {
    method: 'POST',
    body: {
      roomId: 'ADM-ROOM',
      password: '',
      nickname: 'Reused',
      inviteToken: inviteRes.data.token
    }
  });
  assert.equal(reusedInvite.status, 403);

  // 解锁房门并重置密码：旧密码被拒，新密码可进
  assert.equal((await adminSock.emitAction('admin:toggleRoomLock', { locked: false })).ok, true);
  const passReset = await superAdmin.request('/api/admin/room/password', {
    method: 'POST',
    body: { password: 'newpass999' }
  });
  assert.equal(passReset.status, 200);

  const freshUser = new TestHttpClient(baseUrl);
  await freshUser.request('/api/me');
  assert.equal(
    (
      await freshUser.request('/api/room/enter', {
        method: 'POST',
        body: { roomId: 'ADM-ROOM', password: 'roompass1', nickname: 'FreshUser' }
      })
    ).status,
    403
  );
  assert.equal(
    (
      await freshUser.request('/api/room/enter', {
        method: 'POST',
        body: { roomId: 'ADM-ROOM', password: 'newpass999', nickname: 'FreshUser' }
      })
    ).status,
    200
  );

  // 6. 强踢并拉黑成员：收到 room:kicked、Socket 断连、/api/me 失效、不可重进；解封后可重进
  const liveState = adminSock.latestState();
  const capBSlot = liveState.players.find((p) => p.name === 'CapBPlayer');
  const kickPromise = p2Sock.waitForKicked();
  const kickAck = await adminSock.emitAction('admin:kickMember', {
    targetType: 'player',
    targetId: capBSlot.id,
    ban: true,
    reason: '违规炸麦'
  });
  assert.equal(kickAck.ok, true);
  const kickedPayload = await kickPromise;
  assert.equal(kickedPayload.banned, true);
  await p2Sock.closedPromise;

  const p2AfterKickMe = await p2Client.request('/api/me');
  assert.equal(p2AfterKickMe.data.authenticated, false);

  const p2RejoinBanned = await p2Client.request('/api/room/enter', {
    method: 'POST',
    body: { roomId: 'ADM-ROOM', password: 'newpass999', nickname: 'CapBPlayer' }
  });
  assert.equal(p2RejoinBanned.status, 403);

  const stateWithBan = await adminSock.waitForState((s) => s.adminControl.bannedUsers.length === 1);
  assert.equal(
    (await adminSock.emitAction('admin:unbanMember', { banId: stateWithBan.adminControl.bannedUsers[0].id })).ok,
    true
  );
  const p2RejoinAfterUnban = await p2Client.request('/api/room/enter', {
    method: 'POST',
    body: { roomId: 'ADM-ROOM', password: 'newpass999', nickname: 'CapBPlayer' }
  });
  assert.equal(p2RejoinAfterUnban.status, 200);

  // 7. 战术冻结拦截普通房主与队长选人，而管理员可直接代操
  assert.equal((await adminSock.emitAction('player:fillDemo')).ok, true);
  assert.equal((await adminSock.emitAction('draft:start')).ok, true);
  assert.equal((await adminSock.emitAction('admin:toggleFreeze', { frozen: true, reason: '暂停核验' })).ok, true);

  const frozenState = await hostSock.waitForState((s) => s.adminControl.frozen === true);
  const candidate = frozenState.players.find(
    (p) => !frozenState.draft.teamA.includes(p.id) && !frozenState.draft.teamB.includes(p.id)
  );
  assert.equal((await hostSock.emitAction('draft:pick', { playerId: candidate.id })).ok, false);
  assert.equal((await adminSock.emitAction('draft:pick', { playerId: candidate.id })).ok, true);
  assert.equal((await adminSock.emitAction('admin:toggleFreeze', { frozen: false })).ok, true);

  // 8. 管理员退出房间后仍保留管理员会话，全局房间控制台可查询并强制解散房间
  const adminExit = await superAdmin.request('/api/room/exit', { method: 'POST', body: {} });
  assert.equal(adminExit.status, 200);
  assert.equal(adminExit.data.isAdmin, true);

  const roomsList = await superAdmin.request('/api/admin/rooms');
  assert.equal(roomsList.status, 200);
  assert.equal(roomsList.data.rooms.some((r) => r.roomId === 'ADM-ROOM'), true);

  const hostKickedWait = hostSock.waitForKicked();
  const closeRoomRes = await superAdmin.request('/api/admin/rooms/ADM-ROOM/close', {
    method: 'POST',
    body: {}
  });
  assert.equal(closeRoomRes.status, 200);
  await hostKickedWait;
  await hostSock.closedPromise;

  const afterCloseRooms = await superAdmin.request('/api/admin/rooms');
  assert.equal(afterCloseRooms.data.rooms.length, 0);

  // 9. 验证管理员密钥防爆破独立限流（adminRateLimitMax: 4）触发 429
  let hitAdmin429 = false;
  for (let i = 0; i < 6; i += 1) {
    const res = await bruteClient.request('/api/admin/auth', {
      method: 'POST',
      body: { adminKey: 'brute_try_' + i }
    });
    if (res.status === 429) {
      hitAdmin429 = true;
      break;
    }
  }
  assert.equal(hitAdmin429, true);
});
