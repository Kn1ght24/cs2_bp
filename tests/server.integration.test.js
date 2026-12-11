const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { createApp } = require('../server/index');

class HttpSessionClient {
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

class MiniSocketClient {
  constructor(wsUrl, cookieHeader = '') {
    this.wsUrl = wsUrl;
    this.cookieHeader = cookieHeader;
    this.ws = null;
    this.nextAckId = 1;
    this.pendingAcks = new Map();
    this.states = [];
    this.stateWaiters = [];
  }

  connect() {
    return new Promise((resolve, reject) => {
      const options = this.cookieHeader ? { headers: { Cookie: this.cookieHeader } } : undefined;
      const ws = new WebSocket(this.wsUrl, options);
      this.ws = ws;
      let settled = false;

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
    this.stateWaiters = [];
    this.pendingAcks.clear();
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      this.ws.close();
    }
  }
}

test('真多人实时联机闭环与全链路安全策略集成验证', async (t) => {
  const appCtx = createApp({
    nodeEnv: 'test',
    cookieSecure: false,
    enterRateLimitMax: 15
  });

  await new Promise((resolve) => appCtx.server.listen(0, '127.0.0.1', resolve));
  const { port } = appCtx.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`;

  const activeSockets = [];
  t.after(async () => {
    for (const s of activeSockets) s.close();
    await appCtx.close();
  });

  // 1. 健康检查、方法白名单与安全响应头
  const health = await fetch(`${baseUrl}/healthz`);
  assert.equal(health.status, 200);
  const healthJson = await health.json();
  assert.equal(healthJson.ok, true);

  const delRes = await fetch(`${baseUrl}/api/me`, { method: 'DELETE' });
  assert.equal(delRes.status, 405);

  const hostClient = new HttpSessionClient(baseUrl);
  const me1 = await hostClient.request('/api/me');
  assert.equal(me1.status, 200);
  assert.equal(me1.data.authenticated, false);
  assert.equal(me1.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(me1.headers.get('x-frame-options'), 'DENY');
  assert.equal(me1.headers.get('cache-control'), 'no-store');
  const csp = me1.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-inline/);

  // 2. 无 CSRF 拒绝与恶意 SVG 头像拦截
  const noCsrf = await hostClient.request('/api/room/enter', {
    method: 'POST',
    csrf: false,
    body: { roomId: 'CLOUD1', password: 'pass1234', nickname: 'Host' }
  });
  assert.equal(noCsrf.status, 403);

  const svgReject = await hostClient.request('/api/room/enter', {
    method: 'POST',
    body: {
      roomId: 'CLOUD1',
      password: 'pass1234',
      nickname: 'Host',
      avatarUrl: 'data:image/svg+xml;base64,PHN2Zy8+'
    }
  });
  assert.equal(svgReject.status, 400);

  // 3. 未认证 Socket 连接被拒
  const anonSocket = new MiniSocketClient(wsUrl);
  activeSockets.push(anonSocket);
  await assert.rejects(() => anonSocket.connect(), /UNAUTHORIZED/);

  // 4. 房主建房 + 玩家 B 加房 + 错误密码拒绝
  const createRes = await hostClient.request('/api/room/enter', {
    method: 'POST',
    body: { roomId: 'CLOUD-88', password: 'secret88', nickname: 'HostLeader', avatarColor: '#e6b800' }
  });
  assert.equal(createRes.status, 200);
  assert.equal(createRes.data.created, true);
  assert.equal(createRes.data.role, 'host');

  const capBClient = new HttpSessionClient(baseUrl);
  await capBClient.request('/api/me');
  const wrongPass = await capBClient.request('/api/room/enter', {
    method: 'POST',
    body: { roomId: 'CLOUD-88', password: 'wrongpass', nickname: 'CapBUser' }
  });
  assert.equal(wrongPass.status, 403);

  const joinB = await capBClient.request('/api/room/enter', {
    method: 'POST',
    body: { roomId: 'CLOUD-88', password: 'secret88', nickname: 'CapBUser', avatarColor: '#4ea1f3' }
  });
  assert.equal(joinB.status, 200);
  assert.equal(joinB.data.created, false);
  assert.equal(joinB.data.role, 'captainB');

  // 5. 连接双端 Socket，房主补满 10 人后让第 11 人（观战者）加入并连 Socket
  const hostSock = new MiniSocketClient(wsUrl, hostClient.cookieHeader());
  const capBSock = new MiniSocketClient(wsUrl, capBClient.cookieHeader());
  activeSockets.push(hostSock, capBSock);
  await Promise.all([hostSock.connect(), capBSock.connect()]);

  const fillAck = await hostSock.emitAction('player:fillDemo');
  assert.equal(fillAck.ok, true);

  await capBSock.waitForState((s) => s.players.length === 10);

  const specClient = new HttpSessionClient(baseUrl);
  await specClient.request('/api/me');
  const joinSpec = await specClient.request('/api/room/enter', {
    method: 'POST',
    body: { roomId: 'CLOUD-88', password: 'secret88', nickname: 'CasterObs' }
  });
  assert.equal(joinSpec.status, 200);
  assert.equal(joinSpec.data.role, 'spectator');

  const specSock = new MiniSocketClient(wsUrl, specClient.cookieHeader());
  activeSockets.push(specSock);
  await specSock.connect();
  await hostSock.waitForState((s) => s.spectatorCount === 1);

  // 6. 房主抛硬币并开启 5EPL 选人，验证三端同步及权限控制
  const coinAck = await hostSock.emitAction('coin:flip');
  assert.equal(coinAck.ok, true);

  const startDraftAck = await hostSock.emitAction('draft:start');
  assert.equal(startDraftAck.ok, true);
  const draftState = await capBSock.waitForState((s) => s.phase === 'draft' && s.draft.started);

  // 观战者试图选人必须被拒绝
  const specPickAck = await specSock.emitAction('draft:pick', {
    playerId: draftState.players.find(
      (p) => !draftState.draft.teamA.includes(p.id) && !draftState.draft.teamB.includes(p.id)
    ).id
  });
  assert.equal(specPickAck.ok, false);

  // 如果是 A 先手，先由房主选 step 0，让 step 1 轮到队长 B，再测试队长 B 真实远程选人
  if (draftState.room.firstPickTeam === 'A') {
    const pick0Id = draftState.players.find(
      (p) => !draftState.draft.teamA.includes(p.id) && !draftState.draft.teamB.includes(p.id)
    ).id;
    assert.equal((await hostSock.emitAction('draft:pick', { playerId: pick0Id })).ok, true);
  }

  const stateForB = await capBSock.waitForState((s) => {
    if (s.phase !== 'draft' || !s.draft.started || s.draft.completed) return false;
    const seq = ['A', 'B', 'B', 'A', 'A', 'B', 'B', 'A'];
    const base = seq[s.draft.stepIndex];
    const turn = s.room.firstPickTeam === 'A' ? base : base === 'A' ? 'B' : 'A';
    return turn === 'B';
  });
  const pickByBId = stateForB.players.find(
    (p) => !stateForB.draft.teamA.includes(p.id) && !stateForB.draft.teamB.includes(p.id)
  ).id;
  const bPickAck = await capBSock.emitAction('draft:pick', { playerId: pickByBId });
  assert.equal(bPickAck.ok, true);
  await specSock.waitForState((s) => s.draft.teamB.includes(pickByBId));

  // 7. 自动补齐选人并走完 BO5 地图 BP 至 summary
  assert.equal((await hostSock.emitAction('draft:autoComplete')).ok, true);
  assert.equal((await hostSock.emitAction('veto:start')).ok, true);
  const vetoStartState = await capBSock.waitForState((s) => s.phase === 'veto');

  const vetoSteps = [
    { type: 'BAN', team: 'A' },
    { type: 'BAN', team: 'B' },
    { type: 'PICK', team: 'A', sidePicker: 'B', side: 'CT' },
    { type: 'PICK', team: 'B', sidePicker: 'A', side: 'T' },
    { type: 'PICK', team: 'A', sidePicker: 'B', side: 'T' },
    { type: 'PICK', team: 'B', sidePicker: 'A', side: 'CT' }
  ];

  const maps = vetoStartState.activeMapIds;
  const firstVeto = vetoStartState.room.firstVetoTeam;
  const resolveTeam = (logical) => (firstVeto === 'A' ? logical : logical === 'A' ? 'B' : 'A');

  for (let i = 0; i < vetoSteps.length; i += 1) {
    const step = vetoSteps[i];
    const actTeam = resolveTeam(step.team);
    const actSocket = actTeam === 'A' ? hostSock : capBSock;
    assert.equal((await actSocket.emitAction('veto:map', { mapId: maps[i] })).ok, true);
    if (step.type === 'PICK') {
      const sideTeam = resolveTeam(step.sidePicker);
      const sideSocket = sideTeam === 'A' ? hostSock : capBSock;
      assert.equal((await sideSocket.emitAction('veto:side', { side: step.side })).ok, true);
    }
  }

  const vetoDone = await specSock.waitForState((s) => s.veto.completed && s.veto.decider?.mapId === maps[6]);
  assert.equal(vetoDone.veto.decider.mapId, maps[6]);

  assert.equal((await hostSock.emitAction('phase:set', { phase: 'summary' })).ok, true);
  const summaryState = await capBSock.waitForState((s) => s.phase === 'summary');
  assert.equal(summaryState.draft.teamA.length, 5);
  assert.equal(summaryState.draft.teamB.length, 5);

  // 7.5. 观战席 Pick'Em 竞猜、房主赛后录分自动封盘与全端 MVP 投票同步
  const specVoteAck = await specSock.emitAction('pickem:vote', {
    winner: 'A',
    seriesScore: '3-1'
  });
  assert.equal(specVoteAck.ok, true);
  await hostSock.waitForState((s) => s.pickem.votes.some((v) => v.voterName === 'CasterObs' && v.seriesScore === '3-1'));

  // 观战席不得越权录入赛后比分
  const specScoreDenied = await specSock.emitAction('postmatch:setMapScore', {
    mapNum: 1,
    scoreA: 13,
    scoreB: 7
  });
  assert.equal(specScoreDenied.ok, false);

  // 房主依次录入 4 图比分（3:1），验证自动封盘锁定
  assert.equal((await hostSock.emitAction('postmatch:setMapScore', { mapNum: 1, scoreA: 13, scoreB: 7 })).ok, true);
  assert.equal((await hostSock.emitAction('postmatch:setMapScore', { mapNum: 2, scoreA: 9, scoreB: 13 })).ok, true);
  assert.equal((await hostSock.emitAction('postmatch:setMapScore', { mapNum: 3, scoreA: 13, scoreB: 10 })).ok, true);
  assert.equal((await hostSock.emitAction('postmatch:setMapScore', { mapNum: 4, scoreA: 13, scoreB: 6 })).ok, true);

  const postmatchLockedState = await specSock.waitForState(
    (s) => s.postmatch.mapScores.length === 4 && s.pickem.locked === true
  );
  assert.equal(postmatchLockedState.pickem.locked, true);

  // 封盘后观战席尝试改票被拒绝
  const specVoteAfterLock = await specSock.emitAction('pickem:vote', { winner: 'B' });
  assert.equal(specVoteAfterLock.ok, false);

  // 观战席与房主投出 MVP 并同步
  const mvpTargetId = summaryState.draft.teamA[0];
  assert.equal((await specSock.emitAction('postmatch:voteMvp', { playerId: mvpTargetId })).ok, true);
  assert.equal((await hostSock.emitAction('postmatch:voteMvp', { playerId: mvpTargetId })).ok, true);
  const mvpSynced = await capBSock.waitForState((s) => s.postmatch.mvpVotes.length === 2);
  assert.equal(mvpSynced.postmatch.mvpVotes.every((v) => v.playerId === mvpTargetId), true);

  // 8. 刷新 /api/me 恢复会话与状态，以及退出销毁会话
  const refreshMe = await capBClient.request('/api/me');
  assert.equal(refreshMe.status, 200);
  assert.equal(refreshMe.data.authenticated, true);
  assert.equal(refreshMe.data.state.phase, 'summary');

  const exitRes = await capBClient.request('/api/room/exit', { method: 'POST', body: {} });
  assert.equal(exitRes.status, 200);
  const afterExitMe = await capBClient.request('/api/me');
  assert.equal(afterExitMe.data.authenticated, false);

  // 9. 触发进房限流（enterRateLimitMax: 15）
  const spamClient = new HttpSessionClient(baseUrl);
  await spamClient.request('/api/me');
  let hit429 = false;
  for (let i = 0; i < 20; i += 1) {
    const r = await spamClient.request('/api/room/enter', {
      method: 'POST',
      body: { roomId: 'CLOUD-88', password: 'badpassword', nickname: 'Spam' }
    });
    if (r.status === 429) {
      hit429 = true;
      break;
    }
  }
  assert.equal(hit429, true);
});

test('前端构建产物严格 CSP 兼容性与静态资源托管校验', async (t) => {
  const distHtmlPath = path.join(__dirname, '..', 'dist', 'index.html');
  assert.equal(
    fs.existsSync(distHtmlPath),
    true,
    '缺少 dist/index.html，请先运行 npm run build'
  );

  const appCtx = createApp({ nodeEnv: 'test', cookieSecure: false });
  await new Promise((resolve) => appCtx.server.listen(0, '127.0.0.1', resolve));
  const { port } = appCtx.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await appCtx.close();
  });

  const htmlRes = await fetch(`${baseUrl}/`);
  assert.equal(htmlRes.status, 200);
  const csp = htmlRes.headers.get('content-security-policy') || '';
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /style-src 'self'/);
  assert.match(csp, /img-src 'self' data: blob:/);
  assert.doesNotMatch(csp, /unsafe-inline/);
  assert.doesNotMatch(csp, /unsafe-eval/);

  const html = await htmlRes.text();
  assert.match(html, /<script type="module"[^>]+src="\/assets\/[^"]+\.js"/);
  assert.match(html, /<link rel="stylesheet"[^>]+href="\/assets\/[^"]+\.css"/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/i);
  assert.doesNotMatch(html, /<style[\s>]/i);
  assert.doesNotMatch(html, /\sstyle=/i);

  const scriptMatch = html.match(/src="(\/assets\/[^"]+\.js)"/);
  const styleMatch = html.match(/href="(\/assets\/[^"]+\.css)"/);
  assert.ok(scriptMatch && styleMatch);

  const [jsRes, cssRes, iconRes] = await Promise.all([
    fetch(`${baseUrl}${scriptMatch[1]}`),
    fetch(`${baseUrl}${styleMatch[1]}`),
    fetch(`${baseUrl}/favicon.svg`)
  ]);
  assert.equal(jsRes.status, 200);
  assert.equal(cssRes.status, 200);
  assert.equal(iconRes.status, 200);
});

test('头像上传魔数校验与零 blob URL 读取策略验证', async (t) => {
  const avatarServiceSource = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'services', 'avatar.ts'),
    'utf8'
  );
  assert.doesNotMatch(avatarServiceSource, /createObjectURL/);

  const appCtx = createApp({ nodeEnv: 'test', cookieSecure: false });
  await new Promise((resolve) => appCtx.server.listen(0, '127.0.0.1', resolve));
  const { port } = appCtx.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await appCtx.close();
  });

  const client = new HttpSessionClient(baseUrl);
  await client.request('/api/me');

  // 伪造 PNG 头魔数的恶意载荷必须被拒绝
  const forgedRes = await client.request('/api/room/enter', {
    method: 'POST',
    body: {
      roomId: 'AVATAR-01',
      password: 'pass1234',
      nickname: 'BadAvatar',
      avatarUrl: 'data:image/png;base64,SGVsbG8gd29ybGQ='
    }
  });
  assert.equal(forgedRes.status, 400);

  // 合法 JPEG 魔数头像可以顺利建房并同步至玩家公开状态
  const validJpegAvatar = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  const okRes = await client.request('/api/room/enter', {
    method: 'POST',
    body: {
      roomId: 'AVATAR-01',
      password: 'pass1234',
      nickname: 'GoodAvatar',
      avatarColor: '#4ea1f3',
      avatarUrl: validJpegAvatar
    }
  });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.data.state.players[0].avatarUrl, validJpegAvatar);
});

test('地图 BP 服务端倒计时超时自动执行 BAN/PICK 与选边、暂停及冻结联动集成验证', async (t) => {
  const adminKey = 'test_veto_timer_admin_key_987654321';
  const appCtx = createApp({
    nodeEnv: 'test',
    cookieSecure: false,
    adminKey,
    timerTickMs: 25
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

  const hostClient = new HttpSessionClient(baseUrl);
  await hostClient.request('/api/me');
  const enterRes = await hostClient.request('/api/room/enter', {
    method: 'POST',
    body: {
      roomId: 'VETO-TMR',
      password: 'pass1234',
      nickname: 'TimerHost',
      elo: 2550,
      role: 'AWP 狙击',
      adminKey,
      joinAsReferee: false
    }
  });
  assert.equal(enterRes.status, 200);
  assert.equal(enterRes.data.state.players[0].elo, 2550);
  assert.equal(enterRes.data.state.players[0].role, 'AWP 狙击');

  const sock = new MiniSocketClient(wsUrl, hostClient.cookieHeader());
  sockets.push(sock);
  await sock.connect();

  assert.equal((await sock.emitAction('player:fillDemo')).ok, true);
  assert.equal((await sock.emitAction('draft:autoComplete')).ok, true);
  assert.equal((await sock.emitAction('room:updateMeta', { seriesFormat: 'BO3' })).ok, true);
  assert.equal((await sock.emitAction('veto:start')).ok, true);

  // 将 BP 倒计时设为 5 秒（25ms/tick ≈ 125ms）验证第 0 步超时自动 BAN
  assert.equal((await sock.emitAction('admin:setTimer', { scope: 'veto', seconds: 5 })).ok, true);
  const afterBan1 = await sock.waitForState((s) => s.veto.bans.length === 1);
  assert.equal(afterBan1.veto.stepIndex, 1);

  // 暂停倒计时，再手动走完第 1 步 BAN 与第 2 步 PICK（进入 awaitingSide），然后恢复并调至 5s 验证自动选边
  assert.equal((await sock.emitAction('veto:timerToggle')).ok, true);
  const pausedState = await sock.waitForState((s) => s.veto.timerRunning === false);
  assert.equal(pausedState.veto.timerRunning, false);

  const used = new Set(pausedState.veto.bans.map((b) => b.mapId));
  const avail = pausedState.activeMapIds.filter((id) => !used.has(id));
  assert.equal((await sock.emitAction('veto:map', { mapId: avail[0] })).ok, true);
  assert.equal((await sock.emitAction('veto:map', { mapId: avail[1] })).ok, true);

  assert.equal((await sock.emitAction('veto:timerToggle')).ok, true);
  assert.equal((await sock.emitAction('admin:setTimer', { scope: 'veto', seconds: 5 })).ok, true);
  const afterAutoSide = await sock.waitForState((s) => s.veto.picks.length === 1);
  assert.equal(afterAutoSide.veto.picks[0].side === 'CT' || afterAutoSide.veto.picks[0].side === 'T', true);
});

test('1v1 单挑排位赛三舞台并行、自助报分确认、舞台押注与全局房间接口集成验证', async (t) => {
  const adminKey = 'test_duel_admin_key_1234567890';
  const appCtx = createApp({
    nodeEnv: 'test',
    cookieSecure: false,
    adminKey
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

  const hostClient = new HttpSessionClient(baseUrl);
  await hostClient.request('/api/me');
  const createRes = await hostClient.request('/api/room/enter', {
    method: 'POST',
    body: {
      roomId: 'SOLO-1V1',
      password: 'duelpass',
      nickname: 'SoloHost',
      elo: 2350
    }
  });
  assert.equal(createRes.status, 200);

  const p2Client = new HttpSessionClient(baseUrl);
  await p2Client.request('/api/me');
  const joinP2 = await p2Client.request('/api/room/enter', {
    method: 'POST',
    body: { roomId: 'SOLO-1V1', password: 'duelpass', nickname: 'SoloRival', elo: 2150 }
  });
  assert.equal(joinP2.status, 200);

  const hostSock = new MiniSocketClient(wsUrl, hostClient.cookieHeader());
  const p2Sock = new MiniSocketClient(wsUrl, p2Client.cookieHeader());
  sockets.push(hostSock, p2Sock);
  await Promise.all([hostSock.connect(), p2Sock.connect()]);

  // 切换为 1V1 并补至 8 人，校验管理员全局接口返回 1V1 / maxPlayers=16
  assert.equal((await hostSock.emitAction('room:updateMeta', { seriesFormat: '1V1' })).ok, true);
  assert.equal((await hostSock.emitAction('player:fillDemo')).ok, true);
  const lobbyState = await p2Sock.waitForState(
    (s) => s.room.seriesFormat === '1V1' && s.players.length === 8
  );
  assert.equal(lobbyState.maxPlayers, 16);

  const adminClient = new HttpSessionClient(baseUrl);
  await adminClient.request('/api/me');
  const adminLogin = await adminClient.request('/api/admin/auth', {
    method: 'POST',
    body: { adminKey }
  });
  assert.equal(adminLogin.status, 200);
  const roomsRes = await adminClient.request('/api/admin/rooms');
  assert.equal(roomsRes.status, 200);
  const soloSummary = roomsRes.data.rooms.find((r) => r.roomId === 'SOLO-1V1');
  assert.equal(soloSummary.seriesFormat, '1V1');
  assert.equal(soloSummary.maxPlayers, 16);

  // 配置 MR35 规则并开赛，验证统一起始 1000 分、5E 种子与三舞台并行
  assert.equal(
    (await hostSock.emitAction('duel:updateConfig', {
      ruleNote: 'MR35 (先拿35分)',
      seedingMode: 'elo',
      totalRounds: 2
    })).ok,
    true
  );
  assert.equal((await hostSock.emitAction('duel:start')).ok, true);

  let duelState = await p2Sock.waitForState((s) => s.phase === 'duel' && s.duel.started);
  assert.equal(duelState.duel.config.startRating, 1000);
  assert.equal(duelState.duel.swissPools.rounds.length, 1);
  assert.equal(duelState.duel.swissPools.rounds[0].buckets[0].key, '0-0');
  const liveMatches = duelState.duel.matches.filter((m) => m.status === 'live');
  assert.equal(liveMatches.length, 3);
  assert.equal(duelState.duel.matches.filter((m) => m.status === 'queued').length, 1);

  const p2PlayerId = duelState.players.find((p) => p.name === 'SoloRival').id;
  let p2Match = duelState.duel.matches.find((m) => m.p1Id === p2PlayerId || m.p2Id === p2PlayerId);
  assert.ok(p2Match);

  // 若 SoloRival 首轮排在第 4 场候场，先打完舞台 1 让其自动补位上台
  if (p2Match.status === 'queued') {
    const firstStageMatch = liveMatches.find((m) => m.stage === 1) || liveMatches[0];
    assert.equal(
      (await hostSock.emitAction('duel:submitScore', {
        matchId: firstStageMatch.id,
        score1: 35,
        score2: 20
      })).ok,
      true
    );
    duelState = await p2Sock.waitForState(
      (s) => s.duel.matches.find((m) => m.id === p2Match.id)?.status === 'live'
    );
    p2Match = duelState.duel.matches.find((m) => m.id === p2Match.id);
  }

  // 验证另一场进行中对局上 p2Sock 可押注，且对自己所在场次禁止押注
  const otherLive = duelState.duel.matches.find(
    (m) => m.status === 'live' && m.id !== p2Match.id
  );
  assert.ok(otherLive);
  assert.equal(
    (await p2Sock.emitAction('duel:bet', { matchId: p2Match.id, pickPlayerId: p2PlayerId })).ok,
    false
  );
  assert.equal(
    (await p2Sock.emitAction('duel:bet', { matchId: otherLive.id, pickPlayerId: otherLive.p1Id })).ok,
    true
  );

  // p2 提交自助报分 35:26 -> 等待确认 -> 房主批准并推进第 1 轮剩余场次
  assert.equal(
    (await p2Sock.emitAction('duel:submitScore', {
      matchId: p2Match.id,
      score1: p2Match.p1Id === p2PlayerId ? 35 : 26,
      score2: p2Match.p1Id === p2PlayerId ? 26 : 35
    })).ok,
    true
  );
  const pendingState = await hostSock.waitForState(
    (s) => s.duel.matches.find((m) => m.id === p2Match.id)?.status === 'pending_confirm'
  );
  assert.equal(pendingState.duel.matches.find((m) => m.id === p2Match.id).pendingReport.score1 > 0, true);

  assert.equal((await hostSock.emitAction('duel:confirmScore', { matchId: p2Match.id })).ok, true);

  // 完成当前轮全部余下舞台对局
  let latest = await hostSock.waitForState(
    (s) => s.duel.matches.find((m) => m.id === p2Match.id)?.status === 'completed'
  );
  for (;;) {
    const remLive = latest.duel.matches.filter(
      (m) => m.round === 1 && (m.status === 'live' || m.status === 'pending_confirm')
    );
    if (!remLive.length) break;
    assert.equal(
      (await hostSock.emitAction('duel:submitScore', {
        matchId: remLive[0].id,
        score1: 35,
        score2: 24
      })).ok,
      true
    );
    latest = await hostSock.waitForState(
      (s) => s.duel.matches.find((m) => m.id === remLive[0].id)?.status === 'completed'
    );
  }
  assert.equal(latest.duel.currentRoundDone, true);
  assert.equal(latest.duel.canNextRound, true);

  // 进入 summary 结榜
  assert.equal((await hostSock.emitAction('duel:finish')).ok, true);
  const endState = await p2Sock.waitForState((s) => s.phase === 'summary' && s.duel.completed);
  assert.equal(endState.duel.standings.length, 8);
});
