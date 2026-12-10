require('dotenv').config();
const path = require('path');
const http = require('http');
const express = require('express');
const session = require('express-session');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || 'cs2-inhouse-dev-secret';

const sessionMiddleware = session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax' }
});

app.use(express.json({ limit: '3mb' }));
app.use(sessionMiddleware);
app.use(express.static(path.join(__dirname, '..', 'public')));

// 内存房间表：roomId -> { password, state }
const rooms = new Map();

// 创建或加入房间（房间号 + 密码 + 自定义 ID / 头像）
app.post('/api/room/enter', (req, res) => {
  const { roomId, password, nickname, avatarColor, avatarUrl } = req.body || {};
  const cleanRoom = String(roomId || '').trim().toUpperCase();
  const cleanPass = String(password || '').trim();
  const cleanNick = String(nickname || '').trim();

  if (!cleanRoom || !cleanPass || !cleanNick) {
    return res.status(400).json({ ok: false, message: '房间号、密码和玩家 ID 均不能为空' });
  }

  const existing = rooms.get(cleanRoom);
  if (existing && existing.password !== cleanPass) {
    return res.status(403).json({ ok: false, message: '房间密码错误' });
  }
  if (!existing) {
    rooms.set(cleanRoom, { password: cleanPass, state: null });
  }

  req.session.player = {
    roomId: cleanRoom,
    nickname: cleanNick,
    avatarColor: avatarColor || '#e6b800',
    avatarUrl: avatarUrl || ''
  };
  return res.json({ ok: true, created: !existing, player: req.session.player });
});

app.get('/api/me', (req, res) => {
  res.json({ authenticated: Boolean(req.session.player), player: req.session.player || null });
});

app.post('/api/room/exit', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// Socket.IO 房间内实时选人与 BO5 BP 同步
io.use((socket, next) => sessionMiddleware(socket.request, {}, next));

io.on('connection', (socket) => {
  socket.on('room:join', ({ roomId, password }) => {
    const cleanRoom = String(roomId || '').trim().toUpperCase();
    const record = rooms.get(cleanRoom);
    if (!record || record.password !== String(password || '').trim()) {
      socket.emit('room:error', { message: '房间号或密码校验失败' });
      return;
    }
    socket.join(cleanRoom);
    socket.emit('room:state', record.state);
  });

  socket.on('room:sync', ({ roomId, state }) => {
    const cleanRoom = String(roomId || '').trim().toUpperCase();
    const record = rooms.get(cleanRoom);
    if (!record) return;
    record.state = state;
    socket.to(cleanRoom).emit('room:state', state);
  });
});

server.listen(PORT, () => {
  console.log(`CS2 In-House Hub listening on http://localhost:${PORT}`);
});
