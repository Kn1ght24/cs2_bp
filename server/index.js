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
  hashPassword,
  verifyPassword,
  generateCsrfToken,
  verifyCsrfToken,
  sanitizeRoomId,
  sanitizeText,
  sanitizeColor,
  sanitizeAvatarUrl,
  createRateLimiter,
  createActionThrottle,
  allowedMethodsMiddleware,
  securityHeadersMiddleware
} = require('./security');

const {
  getDraftPool,
  getUserRoleInRoom,
  createRoomState,
  joinOrReconnectUser,
  leaveUser,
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

  const maxRooms = options.maxRooms || 200;
  const maxConnectionsPerRoom = options.maxConnectionsPerRoom || 30;
  const roomIdleTtlMs = options.roomIdleTtlMs || 2 * 60 * 60 * 1000;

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

  const actionThrottle = createActionThrottle({ windowMs: 10000, max: 60 });

  // 内存房间表：roomId -> { passwordHash, state, onlineUsers: Map<socketId, userId>, draftTimer, lastActiveAt }
  const rooms = new Map();

  function getOnlineUserIds(record) {
    return [...new Set(record.onlineUsers.values())];
  }

  function broadcastState(roomId, record) {
    io.to(roomId).emit('room:state', getPublicState(record.state, getOnlineUserIds(record)));
  }

  function clearRoomTimer(record) {
    if (record.draftTimer) {
      clearInterval(record.draftTimer);
      record.draftTimer = null;
    }
    record.state.draft.timerRunning = false;
  }

  function startRoomTimer(roomId, record) {
    clearRoomTimer(record);
    record.state.draft.timerRunning = true;
    record.draftTimer = setInterval(() => {
      if (!rooms.has(roomId)) {
        clearRoomTimer(record);
        return;
      }
      const { draft, phase } = record.state;
      if (!draft.started || draft.completed || phase !== 'draft') {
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
          timerSec: draft.timerSec,
          timerRunning: true
        });
      }
    }, 1000);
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

  app.get('/api/me', apiLimiter.middleware, (req, res) => {
    if (!req.session.csrfToken) {
      req.session.csrfToken = generateCsrfToken();
    }

    const auth = req.session.auth;
    if (auth && auth.roomId && auth.userId) {
      const record = rooms.get(auth.roomId);
      if (record) {
        record.lastActiveAt = Date.now();
        return res.json({
          ok: true,
          csrfToken: req.session.csrfToken,
          authenticated: true,
          userId: auth.userId,
          roomId: auth.roomId,
          role: getUserRoleInRoom(record.state, auth.userId),
          state: getPublicState(record.state, getOnlineUserIds(record))
        });
      }
      delete req.session.auth;
    }

    return res.json({
      ok: true,
      csrfToken: req.session.csrfToken,
      authenticated: false,
      userId: null,
      roomId: null,
      role: null,
      state: null
    });
  });

  app.post('/api/room/enter', enterLimiter.middleware, requireCsrf, (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const cleanRoom = sanitizeRoomId(body.roomId);
    const cleanPass = String(body.password ?? '').trim();
    const cleanNick = sanitizeText(body.nickname, 24);
    const cleanColor = sanitizeColor(body.avatarColor, '#e6b800');
    const cleanAvatar = sanitizeAvatarUrl(body.avatarUrl);

    if (!cleanRoom) {
      return res.status(400).json({ ok: false, message: '房间号需为 2~24 位字母、数字、短横线或下划线' });
    }
    // TODO(security): 内战开黑场景允许 4~64 位房间口令，依赖严格限流与 scrypt 加盐哈希防爆破；若扩展用户账号体系需启用高强度密码策略。
    if (cleanPass.length < 4 || cleanPass.length > 64) {
      return res.status(400).json({ ok: false, message: '房间密码长度需为 4~64 位' });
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
      if (rooms.size >= maxRooms) {
        return res.status(503).json({ ok: false, message: '当前在线房间已满，请稍后再试' });
      }
      userId = `u_${crypto.randomBytes(8).toString('hex')}`;
      const state = createRoomState({
        roomId: cleanRoom,
        hostUser: {
          userId,
          nickname: cleanNick,
          avatarColor: cleanColor,
          avatarUrl: cleanAvatar
        }
      });
      record = {
        passwordHash: hashPassword(cleanPass),
        state,
        onlineUsers: new Map(),
        draftTimer: null,
        lastActiveAt: Date.now()
      };
      rooms.set(cleanRoom, record);
      created = true;
    } else {
      if (!verifyPassword(cleanPass, record.passwordHash)) {
        return res.status(403).json({ ok: false, message: '房间密码错误' });
      }
      userId =
        prevAuth && prevAuth.roomId === cleanRoom && prevAuth.userId
          ? prevAuth.userId
          : `u_${crypto.randomBytes(8).toString('hex')}`;

      joinOrReconnectUser(record.state, {
        userId,
        nickname: cleanNick,
        avatarColor: cleanColor,
        avatarUrl: cleanAvatar
      });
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

    req.session.auth = { userId, roomId: cleanRoom };
    return req.session.save((err) => {
      if (err) {
        return res.status(500).json({ ok: false, message: '创建会话失败' });
      }
      const role = getUserRoleInRoom(record.state, userId);
      const publicState = getPublicState(record.state, getOnlineUserIds(record));
      broadcastState(cleanRoom, record);
      return res.json({
        ok: true,
        created,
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

    req.session.destroy(() => {
      res.clearCookie(cookieName, {
        httpOnly: true,
        sameSite: 'lax',
        secure: cookieSecure,
        path: '/'
      });
      res.json({ ok: true });
    });
  });

  // Socket.IO 复用 Session 并执行强认证与单房并发限制
  io.use((socket, next) => sessionMiddleware(socket.request, {}, next));
  io.use((socket, next) => {
    const auth = socket.request.session?.auth;
    if (!auth || !auth.roomId || !auth.userId) {
      return next(new Error('UNAUTHORIZED'));
    }
    const record = rooms.get(auth.roomId);
    if (!record) {
      return next(new Error('ROOM_NOT_FOUND'));
    }
    if (record.onlineUsers.size >= maxConnectionsPerRoom) {
      return next(new Error('ROOM_FULL'));
    }
    socket.data.auth = auth;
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
      if (!liveRecord) {
        return reply({ ok: false, message: '房间已过期或不存在' });
      }

      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
        return reply({ ok: false, message: '无效的操作请求' });
      }

      if (msg.type === 'draft:timerToggle') {
        if (liveRecord.state.hostUserId !== userId) {
          return reply({ ok: false, message: '仅房主可控制选人倒计时' });
        }
        if (
          !liveRecord.state.draft.started ||
          liveRecord.state.draft.completed ||
          liveRecord.state.phase !== 'draft'
        ) {
          return reply({ ok: false, message: '当前不在进行中的选人阶段' });
        }
        if (liveRecord.state.draft.timerRunning) {
          clearRoomTimer(liveRecord);
        } else {
          startRoomTimer(roomId, liveRecord);
        }
        liveRecord.state.version += 1;
        liveRecord.lastActiveAt = Date.now();
        broadcastState(roomId, liveRecord);
        return reply({ ok: true, stateVersion: liveRecord.state.version });
      }

      const res = applyAction(liveRecord.state, userId, msg.type, msg.payload);
      if (!res.ok) {
        return reply({ ok: false, message: res.message });
      }

      if (liveRecord.draftTimer && !liveRecord.state.draft.timerRunning) {
        clearRoomTimer(liveRecord);
      }

      liveRecord.lastActiveAt = Date.now();
      broadcastState(roomId, liveRecord);
      if (res.notice) {
        io.to(roomId).emit('room:notice', { message: res.notice, type: 'success' });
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
