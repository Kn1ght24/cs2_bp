require('dotenv').config();
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const session = require('express-session');
const { Server } = require('socket.io');

const {
  resolveSessionSecret,
  resolveAdminKey,
  verifyAdminKey,
  hashPassword,
  verifyPassword,
  generateCsrfToken,
  verifyCsrfToken,
  sanitizeRoomId,
  sanitizeInviteToken,
  sanitizeText,
  sanitizeColor,
  sanitizeAvatarUrl,
  createRateLimiter,
  createActionThrottle,
  allowedMethodsMiddleware,
  securityHeadersMiddleware
} = require('./security');

const {
  ALL_CS2_MAPS,
  getMaxPlayers,
  getSeriesConfig,
  getDraftPool,
  getUserRoleInRoom,
  createRoomState,
  joinOrReconnectUser,
  promoteUserToAdmin,
  demoteUserFromAdmin,
  leaveUser,
  isUserBanned,
  appendAuditLog,
  resolveActorDisplayName,
  applyAction,
  getPublicState
} = require('./matchEngine');

function parseTrustProxy(raw, isProd) {
  if (raw === undefined || raw === null || raw === '') {
    return isProd ? 1 : false;
  }
  const str = String(raw).trim().toLowerCase();
  if (str === '1' || str === 'true') return 1;
  if (str === '0' || str === 'false') return false;
  const num = Number.parseInt(str, 10);
  return Number.isNaN(num) ? raw : num;
}

function parseCorsOrigins(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const list = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length ? list : null;
}

function createApp(options = {}) {
  const nodeEnv = options.nodeEnv || process.env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';

  const cookieSecure =
    options.cookieSecure !== undefined
      ? Boolean(options.cookieSecure)
      : process.env.COOKIE_SECURE === 'false'
      ? false
      : process.env.COOKIE_SECURE === 'true'
      ? true
      : isProd;

  // TODO(security): 生产环境默认开启 cookieSecure=true 与 __Host- 前缀，需在反向代理开启 HTTPS 与 TRUST_PROXY=1；若内网纯 HTTP 调试可显式设置 COOKIE_SECURE=false。
  const cookieName = isProd && cookieSecure ? '__Host-cs2sid' : 'cs2.sid';
  const trustProxy = parseTrustProxy(options.trustProxy ?? process.env.TRUST_PROXY, isProd);
  const sessionSecret = resolveSessionSecret({
    env: {
      ...process.env,
      NODE_ENV: nodeEnv,
      ...(options.sessionSecret !== undefined ? { SESSION_SECRET: options.sessionSecret } : {})
    }
  });
  const adminKey = resolveAdminKey({
    env: {
      ...process.env,
      NODE_ENV: nodeEnv,
      ...(options.adminKey !== undefined ? { ADMIN_KEY: options.adminKey } : {})
    }
  });

  const maxRooms = options.maxRooms || 200;
  const maxConnectionsPerRoom = options.maxConnectionsPerRoom || 30;
  const roomIdleTtlMs = options.roomIdleTtlMs || 2 * 60 * 60 * 1000;
  const timerTickMs = options.timerTickMs || 1000;

  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) {
    app.set('trust proxy', trustProxy);
  }

  const server = http.createServer(app);
  const corsOrigins = parseCorsOrigins(options.corsOrigin ?? process.env.CORS_ORIGIN);
  const io = new Server(server, {
    maxHttpBufferSize: 64 * 1024,
    ...(corsOrigins ? { cors: { origin: corsOrigins, credentials: true } } : {})
  });

  // TODO(security): 当前房间状态与 express-session 使用进程内存存储；若未来横向扩展多实例，需迁移至 Redis Store 与 Socket.IO Redis Adapter。
  const sessionMiddleware = session({
    name: cookieName,
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    proxy: Boolean(trustProxy),
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: cookieSecure,
      maxAge: 12 * 60 * 60 * 1000
    }
  });

  const enterLimiter = createRateLimiter({
    windowMs: options.enterRateLimitWindowMs || 5 * 60 * 1000,
    max: options.enterRateLimitMax || 30,
    message: '进房尝试过于频繁，请稍后再试'
  });

  const apiLimiter = createRateLimiter({
    windowMs: options.apiRateLimitWindowMs || 60 * 1000,
    max: options.apiRateLimitMax || 180
  });

  const adminAuthLimiter = createRateLimiter({
    windowMs: options.adminRateLimitWindowMs || 15 * 60 * 1000,
    max: options.adminRateLimitMax || 10,
    message: '管理员密钥验证尝试过于频繁，请稍后再试'
  });

  const actionThrottle = createActionThrottle({ windowMs: 10000, max: 60 });

  // 内存房间表：roomId -> { passwordHash, state, onlineUsers: Map<socketId, userId>, invites: Map<token, object>, draftTimer, createdAt, lastActiveAt }
  const rooms = new Map();

  function getOnlineUserIds(record) {
    return [...new Set(record.onlineUsers.values())];
  }

  function hasRoomMember(state, targetUserId) {
    if (!state || !targetUserId) return false;
    return Boolean(
      state.hostUserId === targetUserId ||
        (state.admins || []).some((a) => a.userId === targetUserId) ||
        state.players.some((p) => p.ownerUserId === targetUserId) ||
        state.spectators.some((s) => s.userId === targetUserId)
    );
  }

  function syncSocketAdminFlag(record, targetUserId, isAdminFlag) {
    if (!record || !targetUserId) return;
    for (const [sid, uid] of record.onlineUsers.entries()) {
      if (uid === targetUserId) {
        const sock = io.sockets.sockets.get(sid);
        if (sock && sock.data.auth) {
          sock.data.auth.isAdmin = Boolean(isAdminFlag);
        }
      }
    }
  }

  function kickUserFromRoom(roomId, record, targetUserId, reason, banned = false) {
    if (!record || !targetUserId) return;
    for (const [sid, uid] of [...record.onlineUsers.entries()]) {
      if (uid === targetUserId) {
        record.onlineUsers.delete(sid);
        const sock = io.sockets.sockets.get(sid);
        if (sock) {
          sock.emit('room:kicked', {
            roomId,
            reason: reason || '你已被管理员移出当前房间',
            banned: Boolean(banned)
          });
          if (sock.request?.session) {
            delete sock.request.session.auth;
            sock.request.session.save(() => {
              setTimeout(() => sock.disconnect(true), 40);
            });
          } else {
            setTimeout(() => sock.disconnect(true), 40);
          }
        }
      }
    }
  }

  function broadcastState(roomId, record) {
    io.to(roomId).emit('room:state', getPublicState(record.state, getOnlineUserIds(record)));
  }

  function clearRoomTimer(record) {
    if (record.draftTimer) {
      clearInterval(record.draftTimer);
      record.draftTimer = null;
    }
    if (record.state?.draft) record.state.draft.timerRunning = false;
    if (record.state?.veto) record.state.veto.timerRunning = false;
  }

  function startDraftTimer(roomId, record) {
    clearRoomTimer(record);
    record.state.draft.timerRunning = true;
    record.draftTimer = setInterval(() => {
      if (!rooms.has(roomId)) {
        clearRoomTimer(record);
        return;
      }
      const { draft, phase, adminControl } = record.state;
      if (!draft.started || draft.completed || phase !== 'draft' || adminControl?.frozen) {
        clearRoomTimer(record);
        record.state.version += 1;
        broadcastState(roomId, record);
        return;
      }

      draft.timerSec -= 1;
      if (draft.timerSec <= 0) {
        const pool = getDraftPool(record.state).sort((a, b) => b.elo - a.elo);
        if (pool.length) {
          const picked = pool[0];
          const res = applyAction(
            record.state,
            null,
            'draft:pick',
            { playerId: picked.id },
            { force: true }
          );
          if (!res.ok || record.state.draft.completed) {
            clearRoomTimer(record);
          }
          record.lastActiveAt = Date.now();
          broadcastState(roomId, record);
          io.to(roomId).emit('room:notice', {
            message: `超时自动选择：${picked.name}`,
            type: 'warn'
          });
        } else {
          clearRoomTimer(record);
          record.state.version += 1;
          broadcastState(roomId, record);
        }
      } else {
        io.to(roomId).emit('room:tick', {
          scope: 'draft',
          timerSec: draft.timerSec,
          timerRunning: true
        });
      }
    }, timerTickMs);
  }

  function startVetoTimer(roomId, record) {
    clearRoomTimer(record);
    record.state.veto.timerRunning = true;
    record.draftTimer = setInterval(() => {
      if (!rooms.has(roomId)) {
        clearRoomTimer(record);
        return;
      }
      const { veto, phase, adminControl } = record.state;
      if (!veto.started || veto.completed || phase !== 'veto' || adminControl?.frozen) {
        clearRoomTimer(record);
        record.state.version += 1;
        broadcastState(roomId, record);
        return;
      }

      veto.timerSec -= 1;
      if (veto.timerSec <= 0) {
        if (veto.awaitingSide) {
          const pending = veto.awaitingSide;
          const autoSide = crypto.randomInt(0, 2) === 0 ? 'CT' : 'T';
          const res = applyAction(
            record.state,
            null,
            'veto:side',
            { side: autoSide },
            { force: true }
          );
          if (!res.ok || record.state.veto.completed) {
            clearRoomTimer(record);
          }
          record.lastActiveAt = Date.now();
          broadcastState(roomId, record);
          io.to(roomId).emit('room:notice', {
            message: `超时自动选边：MAP ${pending.mapNum} 选择 ${autoSide}`,
            type: 'warn'
          });
          return;
        }

        const cfg = getSeriesConfig(record.state);
        const step = cfg.steps[veto.stepIndex];
        const used = new Set([
          ...veto.bans.map((b) => b.mapId),
          ...veto.picks.map((p) => p.mapId)
        ]);
        const available = record.state.activeMapIds.filter((id) => !used.has(id));
        if (step && available.length) {
          const autoMapId = available[crypto.randomInt(0, available.length)];
          const mapDesc = ALL_CS2_MAPS.find((m) => m.id === autoMapId);
          const res = applyAction(
            record.state,
            null,
            'veto:map',
            { mapId: autoMapId },
            { force: true }
          );
          if (!res.ok || record.state.veto.completed) {
            clearRoomTimer(record);
          }
          record.lastActiveAt = Date.now();
          broadcastState(roomId, record);
          io.to(roomId).emit('room:notice', {
            message: `超时自动 ${step.type}：${mapDesc ? mapDesc.name : autoMapId}`,
            type: 'warn'
          });
        } else {
          clearRoomTimer(record);
          record.state.version += 1;
          broadcastState(roomId, record);
        }
      } else {
        io.to(roomId).emit('room:tick', {
          scope: 'veto',
          timerSec: veto.timerSec,
          timerRunning: true
        });
      }
    }, timerTickMs);
  }

  const gcIntervalMs = Math.min(60000, Math.max(5000, Math.floor(roomIdleTtlMs / 4)));
  const gcTimer = setInterval(() => {
    const now = Date.now();
    for (const [roomId, record] of rooms.entries()) {
      if (record.onlineUsers.size === 0 && now - record.lastActiveAt > roomIdleTtlMs) {
        clearRoomTimer(record);
        rooms.delete(roomId);
      }
    }
  }, gcIntervalMs);
  if (typeof gcTimer.unref === 'function') gcTimer.unref();

  app.use(allowedMethodsMiddleware);
  app.use(securityHeadersMiddleware);

  // 云平台健康检查端点：不创建 session，不计入业务限流
  app.get('/healthz', (req, res) => {
    res.json({
      ok: true,
      rooms: rooms.size,
      uptimeSec: Math.round(process.uptime())
    });
  });

  app.use(express.json({ limit: '256kb' }));
  app.use((err, req, res, next) => {
    if (err && (err.type === 'entity.too.large' || err instanceof SyntaxError)) {
      return res.status(400).json({ ok: false, message: '请求数据格式错误或体积超限' });
    }
    return next(err);
  });

  app.use(sessionMiddleware);
  const distDir = path.join(__dirname, '..', 'dist');
  const publicDir = path.join(__dirname, '..', 'public');
  const staticDir = fs.existsSync(path.join(distDir, 'index.html')) ? distDir : publicDir;
  app.use(express.static(staticDir, { etag: true, index: 'index.html' }));

  function requireCsrf(req, res, next) {
    const expected = req.session?.csrfToken;
    const provided = req.get('x-csrf-token');
    if (!verifyCsrfToken(expected, provided)) {
      return res.status(403).json({ ok: false, message: '安全令牌校验失败，请刷新页面重试' });
    }
    return next();
  }

  function requireAdmin(req, res, next) {
    if (!adminKey) {
      return res.status(403).json({ ok: false, message: '管理员模式未启用' });
    }
    if (!req.session?.isAdmin) {
      return res.status(403).json({ ok: false, message: '需要管理员权限' });
    }
    return next();
  }

  app.get('/api/me', apiLimiter.middleware, (req, res) => {
    if (!req.session.csrfToken) {
      req.session.csrfToken = generateCsrfToken();
    }

    const isAdmin = Boolean(adminKey && req.session?.isAdmin);
    if (req.session?.isAdmin && !adminKey) {
      req.session.isAdmin = false;
    }

    const auth = req.session.auth;
    if (auth && auth.roomId && auth.userId) {
      const record = rooms.get(auth.roomId);
      const validMember =
        record &&
        (isAdmin ||
          (!isUserBanned(record.state, auth.userId, null) &&
            hasRoomMember(record.state, auth.userId)));

      if (record && validMember) {
        record.lastActiveAt = Date.now();
        return res.json({
          ok: true,
          csrfToken: req.session.csrfToken,
          authenticated: true,
          isAdmin,
          adminEnabled: Boolean(adminKey),
          userId: auth.userId,
          roomId: auth.roomId,
          role: getUserRoleInRoom(record.state, auth.userId, { isAdmin }),
          state: getPublicState(record.state, getOnlineUserIds(record))
        });
      }
      delete req.session.auth;
    }

    return res.json({
      ok: true,
      csrfToken: req.session.csrfToken,
      authenticated: false,
      isAdmin,
      adminEnabled: Boolean(adminKey),
      userId: null,
      roomId: null,
      role: null,
      state: null
    });
  });

  app.post('/api/admin/auth', adminAuthLimiter.middleware, requireCsrf, (req, res) => {
    if (!adminKey) {
      return res.status(403).json({ ok: false, message: '当前环境未启用管理员模式' });
    }
    const provided = String(req.body?.adminKey ?? '');
    if (!verifyAdminKey(provided, adminKey)) {
      return res.status(403).json({ ok: false, message: '管理员密钥无效' });
    }

    req.session.isAdmin = true;
    const auth = req.session.auth;
    let role = null;
    let publicState = null;

    if (auth && auth.roomId && auth.userId) {
      const record = rooms.get(auth.roomId);
      if (record) {
        promoteUserToAdmin(record.state, auth.userId);
        syncSocketAdminFlag(record, auth.userId, true);
        record.lastActiveAt = Date.now();
        broadcastState(auth.roomId, record);
        role = getUserRoleInRoom(record.state, auth.userId, { isAdmin: true });
        publicState = getPublicState(record.state, getOnlineUserIds(record));
      }
    }

    return req.session.save((err) => {
      if (err) {
        return res.status(500).json({ ok: false, message: '保存管理员会话失败' });
      }
      return res.json({
        ok: true,
        isAdmin: true,
        role,
        state: publicState
      });
    });
  });

  app.post('/api/admin/logout', apiLimiter.middleware, requireCsrf, (req, res) => {
    req.session.isAdmin = false;
    const auth = req.session.auth;
    let role = null;
    let publicState = null;

    if (auth && auth.roomId && auth.userId) {
      const record = rooms.get(auth.roomId);
      if (record) {
        demoteUserFromAdmin(record.state, auth.userId);
        syncSocketAdminFlag(record, auth.userId, false);
        record.lastActiveAt = Date.now();
        broadcastState(auth.roomId, record);
        role = getUserRoleInRoom(record.state, auth.userId, { isAdmin: false });
        publicState = getPublicState(record.state, getOnlineUserIds(record));
      }
    }

    return req.session.save((err) => {
      if (err) {
        return res.status(500).json({ ok: false, message: '更新会话失败' });
      }
      return res.json({
        ok: true,
        isAdmin: false,
        role,
        state: publicState
      });
    });
  });

  app.get('/api/admin/rooms', apiLimiter.middleware, requireAdmin, (req, res) => {
    const list = [];
    for (const [id, record] of rooms.entries()) {
      const onlineIds = getOnlineUserIds(record);
      list.push({
        roomId: id,
        title: record.state.room.title,
        seriesFormat: record.state.room.seriesFormat,
        phase: record.state.phase,
        playerCount: record.state.players.length,
        maxPlayers: getMaxPlayers(record.state),
        onlineCount: onlineIds.length,
        spectatorCount: record.state.spectators.length,
        adminCount: (record.state.admins || []).length,
        roomLocked: Boolean(record.state.adminControl?.roomLocked),
        frozen: Boolean(record.state.adminControl?.frozen),
        createdAt: record.createdAt || record.lastActiveAt,
        lastActiveAt: record.lastActiveAt
      });
    }
    list.sort((a, b) => b.lastActiveAt - a.lastActiveAt);
    return res.json({ ok: true, rooms: list });
  });

  app.post('/api/admin/rooms/:roomId/close', apiLimiter.middleware, requireAdmin, requireCsrf, (req, res) => {
    const cleanRoom = sanitizeRoomId(req.params.roomId);
    if (!cleanRoom) {
      return res.status(400).json({ ok: false, message: '无效的房间号' });
    }
    const record = rooms.get(cleanRoom);
    if (!record) {
      return res.status(404).json({ ok: false, message: '目标房间不存在或已销毁' });
    }

    clearRoomTimer(record);
    for (const [sid] of [...record.onlineUsers.entries()]) {
      record.onlineUsers.delete(sid);
      const sock = io.sockets.sockets.get(sid);
      if (sock) {
        sock.emit('room:kicked', {
          roomId: cleanRoom,
          reason: '该房间已被管理员强制解散',
          banned: false
        });
        if (sock.request?.session) {
          delete sock.request.session.auth;
          sock.request.session.save(() => {
            setTimeout(() => sock.disconnect(true), 40);
          });
        } else {
          setTimeout(() => sock.disconnect(true), 40);
        }
      }
    }
    rooms.delete(cleanRoom);

    if (req.session?.auth?.roomId === cleanRoom) {
      delete req.session.auth;
      return req.session.save(() => res.json({ ok: true, roomId: cleanRoom }));
    }
    return res.json({ ok: true, roomId: cleanRoom });
  });

  app.post('/api/admin/room/password', apiLimiter.middleware, requireAdmin, requireCsrf, (req, res) => {
    const auth = req.session?.auth;
    if (!auth || !auth.roomId) {
      return res.status(400).json({ ok: false, message: '请先进入目标房间后再修改房间密码' });
    }
    const record = rooms.get(auth.roomId);
    if (!record) {
      return res.status(404).json({ ok: false, message: '房间已过期或不存在' });
    }
    const nextPass = String(req.body?.password ?? '').trim();
    if (nextPass.length < 4 || nextPass.length > 64) {
      return res.status(400).json({ ok: false, message: '新密码长度需为 4~64 位' });
    }

    record.passwordHash = hashPassword(nextPass);
    const actorName = resolveActorDisplayName(record.state, auth.userId);
    appendAuditLog(record.state, auth.userId, actorName, '重置房间密码', `${actorName} 已重置本房间入房密码`);
    record.state.version += 1;
    record.lastActiveAt = Date.now();
    broadcastState(auth.roomId, record);
    io.to(auth.roomId).emit('room:notice', {
      message: '管理员已重置房间密码（已入房成员不受影响）',
      type: 'info'
    });
    return res.json({ ok: true });
  });

  app.post('/api/admin/room/invite', apiLimiter.middleware, requireAdmin, requireCsrf, (req, res) => {
    const auth = req.session?.auth;
    if (!auth || !auth.roomId) {
      return res.status(400).json({ ok: false, message: '请先进入房间再生成免密直通邀请' });
    }
    const record = rooms.get(auth.roomId);
    if (!record) {
      return res.status(404).json({ ok: false, message: '房间已过期或不存在' });
    }

    const now = Date.now();
    for (const [tk, inv] of record.invites.entries()) {
      if (inv.expiresAt <= now || inv.usedCount >= inv.maxUses) {
        record.invites.delete(tk);
      }
    }

    const ttlRaw = Number.parseInt(String(req.body?.ttlMinutes ?? '15'), 10);
    const ttlMinutes = Number.isNaN(ttlRaw) ? 15 : Math.max(5, Math.min(120, ttlRaw));
    const maxUsesRaw = Number.parseInt(String(req.body?.maxUses ?? '1'), 10);
    const maxUses = Number.isNaN(maxUsesRaw) ? 1 : Math.max(1, Math.min(10, maxUsesRaw));

    let targetPlayerId = null;
    if (req.body?.targetPlayerId) {
      const requested = String(req.body.targetPlayerId);
      const slot = record.state.players.find((p) => p.id === requested && !p.ownerUserId);
      if (!slot) {
        return res.status(400).json({ ok: false, message: '目标指定槽位不存在或已被认领' });
      }
      targetPlayerId = slot.id;
    }

    const token = crypto.randomBytes(16).toString('base64url');
    const expiresAt = now + ttlMinutes * 60 * 1000;
    const actorName = resolveActorDisplayName(record.state, auth.userId);
    record.invites.set(token, {
      token,
      createdAt: now,
      expiresAt,
      maxUses,
      usedCount: 0,
      targetPlayerId,
      createdByName: actorName
    });

    appendAuditLog(
      record.state,
      auth.userId,
      actorName,
      '生成定向直通邀请',
      `有效期 ${ttlMinutes} 分钟，可用 ${maxUses} 次${targetPlayerId ? `，绑定槽位 ${targetPlayerId}` : ''}`
    );
    record.state.version += 1;
    record.lastActiveAt = now;
    broadcastState(auth.roomId, record);

    return res.json({
      ok: true,
      token,
      expiresAt,
      maxUses,
      targetPlayerId
    });
  });

  function maybeRateLimitAdminKeyInEnter(req, res, next) {
    const provided = typeof req.body?.adminKey === 'string' ? req.body.adminKey.trim() : '';
    if (!provided) return next();
    return adminAuthLimiter.middleware(req, res, next);
  }

  app.post('/api/room/enter', enterLimiter.middleware, requireCsrf, maybeRateLimitAdminKeyInEnter, (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const cleanRoom = sanitizeRoomId(body.roomId);
    const cleanPass = String(body.password ?? '').trim();
    const cleanNick = sanitizeText(body.nickname, 24);
    const cleanColor = sanitizeColor(body.avatarColor, '#e6b800');
    const cleanAvatar = sanitizeAvatarUrl(body.avatarUrl);
    const providedAdminKey = typeof body.adminKey === 'string' ? body.adminKey.trim() : '';
    const inviteToken = sanitizeInviteToken(body.inviteToken);

    let isAdminSession = Boolean(adminKey && req.session?.isAdmin);
    if (providedAdminKey) {
      if (!adminKey || !verifyAdminKey(providedAdminKey, adminKey)) {
        return res.status(403).json({ ok: false, message: '管理员密钥无效' });
      }
      isAdminSession = true;
    }

    const joinAsReferee = isAdminSession ? body.joinAsReferee !== false : false;

    if (!cleanRoom) {
      return res.status(400).json({ ok: false, message: '房间号需为 2~24 位字母、数字、短横线或下划线' });
    }
    if (!cleanNick) {
      return res.status(400).json({ ok: false, message: '玩家 ID 不能为空' });
    }
    if (cleanAvatar === null) {
      return res.status(400).json({ ok: false, message: '头像仅支持 120KB 以内的 PNG / JPEG / WebP 图片' });
    }

    const prevAuth = req.session.auth;
    let record = rooms.get(cleanRoom);
    let created = false;
    let userId = null;

    if (!record) {
      if (!isAdminSession && (cleanPass.length < 4 || cleanPass.length > 64)) {
        return res.status(400).json({ ok: false, message: '房间密码长度需为 4~64 位' });
      }
      if (isAdminSession && cleanPass && (cleanPass.length < 4 || cleanPass.length > 64)) {
        return res.status(400).json({ ok: false, message: '房间密码长度需为 4~64 位（也可留空自动生成）' });
      }
      if (rooms.size >= maxRooms) {
        return res.status(503).json({ ok: false, message: '当前在线房间已满，请稍后再试' });
      }
      const effectivePass = cleanPass || crypto.randomBytes(9).toString('base64url');
      userId = `u_${crypto.randomBytes(8).toString('hex')}`;
      const state = createRoomState({
        roomId: cleanRoom,
        hostUser: {
          userId,
          nickname: cleanNick,
          avatarColor: cleanColor,
          avatarUrl: cleanAvatar,
          elo: body.elo,
          role: body.role
        },
        isAdmin: isAdminSession,
        joinAsReferee
      });
      record = {
        passwordHash: hashPassword(effectivePass),
        state,
        onlineUsers: new Map(),
        invites: new Map(),
        draftTimer: null,
        createdAt: Date.now(),
        lastActiveAt: Date.now()
      };
      rooms.set(cleanRoom, record);
      created = true;
    } else {
      userId =
        prevAuth && prevAuth.roomId === cleanRoom && prevAuth.userId
          ? prevAuth.userId
          : `u_${crypto.randomBytes(8).toString('hex')}`;

      let targetPlayerId = null;
      if (!isAdminSession) {
        if (isUserBanned(record.state, userId, cleanNick)) {
          return res.status(403).json({ ok: false, message: '你已被管理员禁止加入该房间' });
        }

        const now = Date.now();
        const invite = inviteToken ? record.invites.get(inviteToken) : null;
        if (inviteToken && (!invite || invite.expiresAt <= now || invite.usedCount >= invite.maxUses)) {
          if (invite) record.invites.delete(inviteToken);
          return res.status(403).json({ ok: false, message: '定向直通邀请已失效或已用尽，请向管理员重新获取' });
        }

        if (invite) {
          invite.usedCount += 1;
          targetPlayerId = invite.targetPlayerId || null;
          if (invite.usedCount >= invite.maxUses) {
            record.invites.delete(inviteToken);
          }
        } else {
          const isReconnectingMember = hasRoomMember(record.state, userId);
          if (record.state.adminControl?.roomLocked && !isReconnectingMember) {
            return res.status(403).json({ ok: false, message: '房间已被管理员锁定，暂不允许新成员加入' });
          }
          // TODO(security): 内战开黑场景允许 4~64 位房间口令，依赖严格限流与 scrypt 加盐哈希防爆破；若扩展用户账号体系需启用高强度密码策略。
          if (!verifyPassword(cleanPass, record.passwordHash)) {
            return res.status(403).json({ ok: false, message: '房间密码错误' });
          }
        }
      }

      const joinRes = joinOrReconnectUser(record.state, {
        userId,
        nickname: cleanNick,
        avatarColor: cleanColor,
        avatarUrl: cleanAvatar,
        elo: body.elo,
        role: body.role,
        isAdmin: isAdminSession,
        joinAsReferee,
        targetPlayerId
      });
      if (joinRes && joinRes.ok === false) {
        return res.status(403).json({ ok: false, message: joinRes.message || '当前房间已满员' });
      }
      record.lastActiveAt = Date.now();
    }

    // 若同一浏览器会话此前处于另一间房，先清理其旧房间占用与连接
    if (prevAuth && prevAuth.roomId && prevAuth.roomId !== cleanRoom) {
      const oldRecord = rooms.get(prevAuth.roomId);
      if (oldRecord) {
        for (const [sid, uid] of oldRecord.onlineUsers.entries()) {
          if (uid === prevAuth.userId) {
            oldRecord.onlineUsers.delete(sid);
            io.sockets.sockets.get(sid)?.disconnect(true);
          }
        }
        leaveUser(oldRecord.state, prevAuth.userId, getOnlineUserIds(oldRecord));
        oldRecord.lastActiveAt = Date.now();
        broadcastState(prevAuth.roomId, oldRecord);
      }
    }

    req.session.isAdmin = isAdminSession;
    req.session.auth = { userId, roomId: cleanRoom };
    return req.session.save((err) => {
      if (err) {
        return res.status(500).json({ ok: false, message: '创建会话失败' });
      }
      const role = getUserRoleInRoom(record.state, userId, { isAdmin: isAdminSession });
      const publicState = getPublicState(record.state, getOnlineUserIds(record));
      broadcastState(cleanRoom, record);
      return res.json({
        ok: true,
        created,
        isAdmin: isAdminSession,
        userId,
        roomId: cleanRoom,
        role,
        state: publicState
      });
    });
  });

  app.post('/api/room/exit', apiLimiter.middleware, requireCsrf, (req, res) => {
    const auth = req.session?.auth;
    if (auth && auth.roomId && auth.userId) {
      const record = rooms.get(auth.roomId);
      if (record) {
        for (const [sid, uid] of record.onlineUsers.entries()) {
          if (uid === auth.userId) {
            record.onlineUsers.delete(sid);
            io.sockets.sockets.get(sid)?.disconnect(true);
          }
        }
        leaveUser(record.state, auth.userId, getOnlineUserIds(record));
        if (!record.state.draft.started && record.draftTimer) {
          clearRoomTimer(record);
        }
        record.lastActiveAt = Date.now();
        broadcastState(auth.roomId, record);
      }
    }

    if (adminKey && req.session?.isAdmin) {
      delete req.session.auth;
      return req.session.save(() => {
        res.json({ ok: true, isAdmin: true });
      });
    }

    req.session.destroy(() => {
      res.clearCookie(cookieName, {
        httpOnly: true,
        sameSite: 'lax',
        secure: cookieSecure,
        path: '/'
      });
      res.json({ ok: true, isAdmin: false });
    });
  });

  // Socket.IO 复用 Session 并执行强认证与单房并发限制
  io.use((socket, next) => sessionMiddleware(socket.request, {}, next));
  io.use((socket, next) => {
    const auth = socket.request.session?.auth;
    const isAdmin = Boolean(adminKey && socket.request.session?.isAdmin);
    if (!auth || !auth.roomId || !auth.userId) {
      return next(new Error('UNAUTHORIZED'));
    }
    const record = rooms.get(auth.roomId);
    if (!record) {
      return next(new Error('ROOM_NOT_FOUND'));
    }
    if (!isAdmin && (isUserBanned(record.state, auth.userId, null) || !hasRoomMember(record.state, auth.userId))) {
      return next(new Error('UNAUTHORIZED'));
    }
    if (record.onlineUsers.size >= maxConnectionsPerRoom) {
      return next(new Error('ROOM_FULL'));
    }
    socket.data.auth = { ...auth, isAdmin };
    return next();
  });

  io.on('connection', (socket) => {
    const { roomId, userId } = socket.data.auth;
    const record = rooms.get(roomId);
    if (!record) {
      socket.disconnect(true);
      return;
    }

    record.onlineUsers.set(socket.id, userId);
    record.lastActiveAt = Date.now();
    socket.join(roomId);
    broadcastState(roomId, record);

    socket.on('room:action', (msg, ack) => {
      const reply = (resPayload) => {
        if (typeof ack === 'function') ack(resPayload);
      };

      if (!actionThrottle.allow(socket.id)) {
        return reply({ ok: false, message: '操作过于频繁，请稍候再试' });
      }

      const liveRecord = rooms.get(roomId);
      if (!liveRecord || !liveRecord.onlineUsers.has(socket.id)) {
        return reply({ ok: false, message: '房间会话已失效或已被移出房间' });
      }

      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
        return reply({ ok: false, message: '无效的操作请求' });
      }

      const socketIsAdmin = Boolean(adminKey && socket.data.auth?.isAdmin);

      if (msg.type === 'draft:timerToggle') {
        if (!socketIsAdmin && liveRecord.state.hostUserId !== userId) {
          return reply({ ok: false, message: '仅房主或管理员可控制选人倒计时' });
        }
        if (
          !liveRecord.state.draft.started ||
          liveRecord.state.draft.completed ||
          liveRecord.state.phase !== 'draft'
        ) {
          return reply({ ok: false, message: '当前不在进行中的选人阶段' });
        }
        if (!liveRecord.state.draft.timerRunning && liveRecord.state.adminControl?.frozen) {
          return reply({ ok: false, message: '裁判已冻结比赛流程，请先解除冻结再开启倒计时' });
        }
        if (liveRecord.state.draft.timerRunning) {
          clearRoomTimer(liveRecord);
        } else {
          startDraftTimer(roomId, liveRecord);
        }
        liveRecord.state.version += 1;
        liveRecord.lastActiveAt = Date.now();
        broadcastState(roomId, liveRecord);
        return reply({ ok: true, stateVersion: liveRecord.state.version });
      }

      if (msg.type === 'veto:timerToggle') {
        if (!socketIsAdmin && liveRecord.state.hostUserId !== userId) {
          return reply({ ok: false, message: '仅房主或管理员可控制 BP 倒计时' });
        }
        if (
          !liveRecord.state.veto.started ||
          liveRecord.state.veto.completed ||
          liveRecord.state.phase !== 'veto'
        ) {
          return reply({ ok: false, message: '当前不在进行中的地图 BP 阶段' });
        }
        if (!liveRecord.state.veto.timerRunning && liveRecord.state.adminControl?.frozen) {
          return reply({ ok: false, message: '裁判已冻结比赛流程，请先解除冻结再开启倒计时' });
        }
        if (liveRecord.state.veto.timerRunning) {
          clearRoomTimer(liveRecord);
        } else {
          startVetoTimer(roomId, liveRecord);
        }
        liveRecord.state.version += 1;
        liveRecord.lastActiveAt = Date.now();
        broadcastState(roomId, liveRecord);
        return reply({ ok: true, stateVersion: liveRecord.state.version });
      }

      const res = applyAction(liveRecord.state, userId, msg.type, msg.payload, {
        isAdmin: socketIsAdmin
      });
      if (!res.ok) {
        return reply({ ok: false, message: res.message });
      }

      if (res.sideEffects?.stopTimer) {
        clearRoomTimer(liveRecord);
      } else if (res.sideEffects?.startTimer === 'veto' || res.sideEffects?.resumeVetoTimer) {
        if (!liveRecord.state.adminControl?.frozen && !liveRecord.state.veto.completed) {
          startVetoTimer(roomId, liveRecord);
        }
      } else if (
        liveRecord.draftTimer &&
        !liveRecord.state.draft.timerRunning &&
        !liveRecord.state.veto.timerRunning
      ) {
        clearRoomTimer(liveRecord);
      }

      if (res.sideEffects?.kickUserId) {
        kickUserFromRoom(
          roomId,
          liveRecord,
          res.sideEffects.kickUserId,
          res.sideEffects.kickReason,
          res.sideEffects.banned
        );
      }

      liveRecord.lastActiveAt = Date.now();
      broadcastState(roomId, liveRecord);
      if (res.notice) {
        io.to(roomId).emit('room:notice', {
          message: res.notice,
          type: msg.type.startsWith('admin:') ? 'info' : 'success'
        });
      }
      return reply({ ok: true, stateVersion: liveRecord.state.version });
    });

    socket.on('disconnect', () => {
      actionThrottle.delete(socket.id);
      const liveRecord = rooms.get(roomId);
      if (!liveRecord) return;
      liveRecord.onlineUsers.delete(socket.id);
      liveRecord.lastActiveAt = Date.now();
      broadcastState(roomId, liveRecord);
    });
  });

  async function close() {
    clearInterval(gcTimer);
    enterLimiter.close();
    apiLimiter.close();
    adminAuthLimiter.close();
    actionThrottle.close();
    for (const record of rooms.values()) {
      clearRoomTimer(record);
    }
    await new Promise((resolve) => io.close(() => resolve()));
    if (server.listening) {
      await new Promise((resolve) => server.close(() => resolve()));
    }
  }

  return { app, server, io, rooms, close };
}

if (require.main === module) {
  const isProd = process.env.NODE_ENV === 'production';
  const host = process.env.HOST || (isProd ? '0.0.0.0' : '127.0.0.1');
  const port = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
  const appCtx = createApp();

  appCtx.server.listen(port, host, () => {
    console.log(`CS2 In-House Hub listening on http://${host}:${port} (env=${process.env.NODE_ENV || 'development'})`);
  });

  const shutdown = () => {
    appCtx.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createApp };
