'use strict';

(function () {
  // =========================================================================
  // 1. Constants & Shared Dictionaries (Mirroring server/matchEngine.js)
  // =========================================================================
  const ALL_CS2_MAPS = [
    { id: 'de_mirage', name: 'MIRAGE', cn: '荒漠迷城', activeDefault: true },
    { id: 'de_dust2', name: 'DUST II', cn: '炙热沙城 II', activeDefault: true },
    { id: 'de_inferno', name: 'INFERNO', cn: '炼狱小镇', activeDefault: true },
    { id: 'de_nuke', name: 'NUKE', cn: '核子危机', activeDefault: true },
    { id: 'de_ancient', name: 'ANCIENT', cn: '远古遗迹', activeDefault: true },
    { id: 'de_anubis', name: 'ANUBIS', cn: '阿努比斯', activeDefault: true },
    { id: 'de_cache', name: 'CACHE', cn: '死城之谜', activeDefault: true },
    { id: 'de_overpass', name: 'OVERPASS', cn: '死亡游乐园', activeDefault: false },
    { id: 'de_train', name: 'TRAIN', cn: '列车停放站', activeDefault: false },
    { id: 'de_vertigo', name: 'VERTIGO', cn: '殒命大厦', activeDefault: false },
    { id: 'de_cobblestone', name: 'COBBLESTONE', cn: '古堡激战', activeDefault: false }
  ];

  const AVATAR_PRESETS = [
    { id: 'gold', color: '#e6b800', label: 'GOLD' },
    { id: 'ct', color: '#4ea1f3', label: 'CT' },
    { id: 't', color: '#e89027', label: 'T' },
    { id: 'emerald', color: '#22c55e', label: 'EMERALD' },
    { id: 'crimson', color: '#f43f5e', label: 'CRIMSON' },
    { id: 'violet', color: '#a855f7', label: 'VIOLET' }
  ];

  const COLOR_CLASS_MAP = {
    '#e6b800': 'avatar-c-e6b800',
    '#4ea1f3': 'avatar-c-4ea1f3',
    '#e89027': 'avatar-c-e89027',
    '#22c55e': 'avatar-c-22c55e',
    '#f43f5e': 'avatar-c-f43f5e',
    '#a855f7': 'avatar-c-a855f7',
    '#06b6d4': 'avatar-c-06b6d4',
    '#eab308': 'avatar-c-eab308',
    '#ef4444': 'avatar-c-ef4444',
    '#84cc16': 'avatar-c-84cc16'
  };

  const ROLES = ['IGL 指挥', 'AWP 狙击', 'ENTRY 突破', 'LURK 自由人', 'SUP 辅助', 'FLEX 全能'];
  const DRAFT_SEQUENCE = ['A', 'B', 'B', 'A', 'A', 'B', 'B', 'A'];
  const BO5_VETO_STEPS = [
    { index: 0, type: 'BAN', team: 'A', label: 'BAN 1' },
    { index: 1, type: 'BAN', team: 'B', label: 'BAN 2' },
    { index: 2, type: 'PICK', team: 'A', mapNum: 1, sidePicker: 'B', label: 'MAP 1' },
    { index: 3, type: 'PICK', team: 'B', mapNum: 2, sidePicker: 'A', label: 'MAP 2' },
    { index: 4, type: 'PICK', team: 'A', mapNum: 3, sidePicker: 'B', label: 'MAP 3' },
    { index: 5, type: 'PICK', team: 'B', mapNum: 4, sidePicker: 'A', label: 'MAP 4' }
  ];

  const SAFE_AVATAR_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
  const ROOM_ID_RE = /^[A-Z0-9_-]{2,24}$/;
  const PREFS_KEY = 'cs2_inhouse_prefs_v4';

  // =========================================================================
  // 2. Zero-innerHTML Safe DOM Builder
  // =========================================================================
  function appendChildSafe(parent, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) {
      for (const item of child) appendChildSafe(parent, item);
      return;
    }
    if (child instanceof Node) {
      parent.appendChild(child);
      return;
    }
    parent.appendChild(document.createTextNode(String(child)));
  }

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    if (props && typeof props === 'object') {
      for (const [key, val] of Object.entries(props)) {
        if (val === undefined || val === null || val === false) continue;
        if (key === 'className') {
          el.className = String(val);
        } else if (key === 'dataset' && typeof val === 'object') {
          for (const [dKey, dVal] of Object.entries(val)) {
            el.dataset[dKey] = String(dVal);
          }
        } else if (key.startsWith('on') && typeof val === 'function') {
          el.addEventListener(key.slice(2).toLowerCase(), val);
        } else if (
          key === 'value' ||
          key === 'checked' ||
          key === 'disabled' ||
          key === 'selected' ||
          key === 'required' ||
          key === 'readOnly'
        ) {
          el[key] = val;
        } else if (key === 'htmlFor') {
          el.htmlFor = String(val);
        } else {
          el.setAttribute(key, String(val));
        }
      }
    }
    appendChildSafe(el, children);
    return el;
  }

  function mount(container, ...nodes) {
    const frag = document.createDocumentFragment();
    for (const node of nodes) {
      appendChildSafe(frag, node);
    }
    container.replaceChildren(frag);
  }

  // =========================================================================
  // 3. Client Application State & Preferences
  // =========================================================================
  function randomToken(len, alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789') {
    const bytes = new Uint8Array(len);
    window.crypto.getRandomValues(bytes);
    let out = '';
    for (let i = 0; i < len; i += 1) {
      out += alphabet[bytes[i] % alphabet.length];
    }
    return out;
  }

  function generateRoomCode() {
    return `CS2-${randomToken(6)}`;
  }

  function generateRoomPassword() {
    return randomToken(6, 'abcdefghjkmnpqrstuvwxyz23456789');
  }

  function sanitizeRoomParam(raw) {
    const cleaned = String(raw || '').trim().toUpperCase();
    return ROOM_ID_RE.test(cleaned) ? cleaned : '';
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return { nickname: '', avatarColor: '#e6b800' };
      const parsed = JSON.parse(raw);
      return {
        nickname: typeof parsed.nickname === 'string' ? parsed.nickname.slice(0, 24) : '',
        avatarColor: COLOR_CLASS_MAP[String(parsed.avatarColor || '').toLowerCase()]
          ? String(parsed.avatarColor).toLowerCase()
          : '#e6b800'
      };
    } catch {
      return { nickname: '', avatarColor: '#e6b800' };
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          nickname: clientState.form.nickname,
          avatarColor: clientState.form.avatarColor
        })
      );
    } catch {
      // ignore storage quota failures
    }
  }

  const initialPrefs = loadPrefs();
  const urlRoom = sanitizeRoomParam(new URLSearchParams(window.location.search).get('room'));

  const clientState = {
    booting: true,
    csrfToken: '',
    connected: false,
    reconnecting: false,
    userId: null,
    roomId: null,
    role: null,
    serverState: null,
    enteredPasswordCache: '',
    invitedRoomMode: Boolean(urlRoom),
    coinAnimating: false,
    entering: false,
    socket: null,
    form: {
      roomId: urlRoom || generateRoomCode(),
      roomPassword: '',
      showPassword: false,
      nickname: initialPrefs.nickname,
      avatarColor: initialPrefs.avatarColor,
      avatarUrl: ''
    }
  };

  // =========================================================================
  // 4. Helpers & Pure Selectors
  // =========================================================================
  function showToast(msg, type = 'info') {
    const root = document.getElementById('toast-root');
    if (!root) return;
    const typeClass =
      type === 'success'
        ? 'is-success'
        : type === 'warn'
        ? 'is-warn'
        : type === 'error'
        ? 'is-error'
        : '';
    const item = h('div', { className: `toast-item ${typeClass}` }, msg);
    root.appendChild(item);
    setTimeout(() => {
      item.classList.add('is-fading');
      setTimeout(() => item.remove(), 220);
    }, 2600);
  }

  function copyTextToClipboard(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => showToast(successMsg, 'success'))
        .catch(() => fallbackCopy(text, successMsg));
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    const ta = h('textarea', {
      value: text,
      className: 'is-hidden'
    });
    // Temporarily visible off-screen via existing CSS would require style; instead keep focusable inside body safely
    ta.className = 'textarea-field';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(successMsg, 'success');
    } catch {
      showToast('复制失败，请手动复制', 'error');
    }
    ta.remove();
  }

  function getColorClass(hex) {
    return COLOR_CLASS_MAP[String(hex || '').toLowerCase()] || 'avatar-c-e6b800';
  }

  function getMap(id) {
    return ALL_CS2_MAPS.find((m) => m.id === id) || null;
  }

  function getPlayer(s, id) {
    if (!s || !Array.isArray(s.players)) return null;
    return s.players.find((p) => p.id === id) || null;
  }

  function getTeamName(s, side) {
    if (!s || !s.room) return side === 'A' ? 'TEAM A' : 'TEAM B';
    return side === 'A' ? s.room.teamAName : s.room.teamBName;
  }

  function resolvePickSides(pick, s) {
    const ctTeamKey = pick.side === 'CT' ? pick.sidePicker : pick.pickedBy;
    const tTeamKey = pick.side === 'T' ? pick.sidePicker : pick.pickedBy;
    return {
      ctTeamKey,
      tTeamKey,
      ctTeamName: getTeamName(s, ctTeamKey),
      tTeamName: getTeamName(s, tTeamKey)
    };
  }

  function getDraftTurnTeam(s, stepIdx) {
    const base = DRAFT_SEQUENCE[stepIdx];
    if (!base) return null;
    return s.room.firstPickTeam === 'A' ? base : base === 'A' ? 'B' : 'A';
  }

  function getVetoTeam(s, logicalTeam) {
    return s.room.firstVetoTeam === 'A' ? logicalTeam : logicalTeam === 'A' ? 'B' : 'A';
  }

  function getDraftPool(s) {
    const picked = new Set([...s.draft.teamA, ...s.draft.teamB]);
    return s.players.filter((p) => !picked.has(p.id));
  }

  function calcAvgElo(s, ids) {
    const valid = ids.map((id) => getPlayer(s, id)).filter(Boolean);
    if (!valid.length) return 0;
    return Math.round(valid.reduce((acc, p) => acc + (Number(p.elo) || 0), 0) / valid.length);
  }

  function getEloTier(elo) {
    if (elo >= 2400) return { label: 'S+', cls: 'tier-sp' };
    if (elo >= 2200) return { label: 'S', cls: 'tier-s' };
    if (elo >= 2000) return { label: 'A+', cls: 'tier-ap' };
    return { label: 'A', cls: 'tier-a' };
  }

  function computeMyRole(s, userId) {
    if (!s || !userId) return 'spectator';
    if (s.hostUserId === userId) return 'host';
    const owned = s.players.find((p) => p.ownerUserId === userId);
    if (owned) {
      if (s.captains.A === owned.id) return 'captainA';
      if (s.captains.B === owned.id) return 'captainB';
      return 'player';
    }
    return 'spectator';
  }

  function isHostUser() {
    const s = clientState.serverState;
    return Boolean(s && clientState.userId && s.hostUserId === clientState.userId);
  }

  function canActAs(teamKey) {
    const s = clientState.serverState;
    if (!s || !clientState.userId) return false;
    if (s.hostUserId === clientState.userId) return true;
    const capId = s.captains[teamKey];
    const cap = capId ? getPlayer(s, capId) : null;
    return Boolean(cap && cap.ownerUserId === clientState.userId);
  }

  function getMapVetoStatus(s, mapId) {
    const ban = s.veto.bans.find((b) => b.mapId === mapId);
    if (ban) return { status: 'BANNED', data: ban };
    const pick = s.veto.picks.find((p) => p.mapId === mapId);
    if (pick) return { status: 'PICKED', data: pick };
    if (s.veto.awaitingSide && s.veto.awaitingSide.mapId === mapId) {
      return { status: 'AWAITING_SIDE', data: s.veto.awaitingSide };
    }
    if (s.veto.decider && s.veto.decider.mapId === mapId) {
      return { status: 'DECIDER', data: s.veto.decider };
    }
    return { status: 'AVAILABLE', data: null };
  }

  function renderAvatarNode(entity, sizeCls = 'avatar-md', badgeOverride = null) {
    const url = typeof entity.avatarUrl === 'string' && SAFE_AVATAR_RE.test(entity.avatarUrl) ? entity.avatarUrl : '';
    const altName = entity.name || entity.nickname || 'P';
    if (url) {
      return h('img', {
        src: url,
        alt: altName,
        className: `avatar-img hud-cut-sm ${sizeCls}`
      });
    }
    const label = badgeOverride || altName.slice(0, 2).toUpperCase();
    const colorCls = getColorClass(entity.color || entity.avatarColor);
    return h('div', { className: `avatar-box font-hud hud-cut-sm ${sizeCls} ${colorCls}` }, label);
  }

  async function compressAvatarFile(file) {
    const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
    if (!allowedTypes.has(file.type)) {
      throw new Error('仅支持 PNG / JPEG / WebP 格式图片');
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('原始图片不能超过 5MB');
    }

    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器不支持头像裁剪');

    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('图片读取失败'));
        image.src = objectUrl;
      });
      const side = Math.min(img.width, img.height);
      const sx = Math.floor((img.width - side) / 2);
      const sy = Math.floor((img.height - side) / 2);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, 128, 128);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      if (!SAFE_AVATAR_RE.test(dataUrl) || dataUrl.length > 100000) {
        throw new Error('头像压缩后仍超过限制，请更换小尺寸图片');
      }
      return dataUrl;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  // =========================================================================
  // 5. Network, Auth Session & Socket.IO Client
  // =========================================================================
  async function apiRequest(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.method && options.method !== 'GET' && clientState.csrfToken) {
      headers.set('X-CSRF-Token', clientState.csrfToken);
    }
    if (options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      headers
    });
    const data = await res.json().catch(() => ({ ok: false, message: '服务响应异常' }));
    if (!res.ok) {
      throw new Error(data.message || `请求失败 (${res.status})`);
    }
    return data;
  }

  function disconnectSocket() {
    if (clientState.socket) {
      clientState.socket.removeAllListeners();
      clientState.socket.disconnect();
      clientState.socket = null;
    }
    clientState.connected = false;
    clientState.reconnecting = false;
  }

  function connectSocket() {
    disconnectSocket();
    if (typeof window.io !== 'function') {
      showToast('Socket.IO 客户端脚本加载失败', 'error');
      return;
    }
    const socket = window.io({ withCredentials: true });
    clientState.socket = socket;

    socket.on('connect', () => {
      clientState.connected = true;
      clientState.reconnecting = false;
      renderHeader();
    });

    socket.on('disconnect', () => {
      clientState.connected = false;
      if (clientState.serverState) {
        clientState.reconnecting = true;
      }
      renderHeader();
    });

    socket.on('connect_error', (err) => {
      clientState.connected = false;
      const msg = err && err.message ? err.message : '';
      if (msg === 'UNAUTHORIZED' || msg === 'ROOM_NOT_FOUND') {
        disconnectSocket();
        clientState.userId = null;
        clientState.roomId = null;
        clientState.role = null;
        clientState.serverState = null;
        showToast('房间会话已失效或房间已过期，请重新进入', 'warn');
        render();
        return;
      }
      if (msg === 'ROOM_FULL') {
        disconnectSocket();
        showToast('房间实时连接数已达上限', 'error');
        return;
      }
      clientState.reconnecting = true;
      renderHeader();
    });

    socket.on('room:state', (nextState) => {
      if (!nextState) return;
      clientState.serverState = nextState;
      clientState.roomId = nextState.roomId;
      clientState.role = computeMyRole(nextState, clientState.userId);
      render();
    });

    socket.on('room:tick', ({ timerSec, timerRunning }) => {
      if (!clientState.serverState) return;
      clientState.serverState.draft.timerSec = timerSec;
      clientState.serverState.draft.timerRunning = Boolean(timerRunning);
      const timerEl = document.getElementById('draft-timer-value');
      if (timerEl) {
        timerEl.textContent = `00:${String(timerSec).padStart(2, '0')}`;
        timerEl.classList.toggle('timer-danger', timerSec <= 10);
      }
    });

    socket.on('room:notice', ({ message, type }) => {
      if (message) showToast(message, type || 'info');
    });
  }

  function sendAction(type, payload = {}) {
    return new Promise((resolve) => {
      if (!clientState.socket || !clientState.connected) {
        showToast('尚未连接房间服务器，正在重连...', 'warn');
        resolve({ ok: false });
        return;
      }
      clientState.socket.emit('room:action', { type, payload }, (ack) => {
        if (!ack || !ack.ok) {
          showToast((ack && ack.message) || '操作被服务端拒绝', 'warn');
          resolve(ack || { ok: false });
          return;
        }
        resolve(ack);
      });
    });
  }

  async function bootstrap() {
    try {
      const me = await apiRequest('/api/me');
      clientState.csrfToken = me.csrfToken || '';
      if (me.authenticated && me.state) {
        clientState.userId = me.userId;
        clientState.roomId = me.roomId;
        clientState.serverState = me.state;
        clientState.role = computeMyRole(me.state, me.userId);
        connectSocket();
      }
    } catch (err) {
      showToast(err.message || '初始化会话失败', 'error');
    } finally {
      clientState.booting = false;
      render();
    }
  }

  async function handleEnterRoomSubmit(e) {
    e.preventDefault();
    if (clientState.entering) return;

    const cleanRoom = sanitizeRoomParam(clientState.form.roomId);
    const cleanPass = String(clientState.form.roomPassword || '').trim();
    const cleanNick = String(clientState.form.nickname || '').trim();

    if (!cleanRoom) {
      showToast('房间号需为 2~24 位字母、数字、短横线或下划线', 'error');
      return;
    }
    if (cleanPass.length < 4 || cleanPass.length > 64) {
      showToast('房间密码长度需为 4~64 位', 'error');
      return;
    }
    if (!cleanNick) {
      showToast('请填写你的游戏 ID', 'error');
      return;
    }

    clientState.entering = true;
    render();
    try {
      const data = await apiRequest('/api/room/enter', {
        method: 'POST',
        body: JSON.stringify({
          roomId: cleanRoom,
          password: cleanPass,
          nickname: cleanNick,
          avatarColor: clientState.form.avatarColor,
          avatarUrl: clientState.form.avatarUrl
        })
      });

      clientState.userId = data.userId;
      clientState.roomId = data.roomId;
      clientState.serverState = data.state;
      clientState.role = computeMyRole(data.state, data.userId);
      clientState.enteredPasswordCache = cleanPass;
      clientState.form.roomId = data.roomId;
      savePrefs();

      // Clean ?room=... query once entered so refresh stays clean
      if (window.location.search) {
        window.history.replaceState(null, '', '/');
      }

      connectSocket();
      showToast(data.created ? `已创建并进入房间 #${data.roomId}` : `已加入房间 #${data.roomId}`, 'success');
    } catch (err) {
      showToast(err.message || '进入房间失败', 'error');
    } finally {
      clientState.entering = false;
      render();
    }
  }

  async function handleExitRoom() {
    try {
      await apiRequest('/api/room/exit', { method: 'POST', body: '{}' });
    } catch {
      // ignore error and still clean local state
    }
    disconnectSocket();
    clientState.userId = null;
    clientState.roomId = null;
    clientState.role = null;
    clientState.serverState = null;
    clientState.enteredPasswordCache = '';
    clientState.form.roomPassword = '';
    clientState.form.showPassword = false;
    closeModal();
    try {
      const me = await apiRequest('/api/me');
      clientState.csrfToken = me.csrfToken || '';
    } catch {
      // ignore
    }
    render();
  }

  // =========================================================================
  // 6. Modals (Confirm, Player Add/Edit, Bulk Import, Map Pool)
  // =========================================================================
  function closeModal() {
    const modal = document.getElementById('modal-root');
    if (!modal) return;
    modal.classList.add('is-hidden');
    modal.replaceChildren();
  }

  function openModal(contentNode) {
    const modal = document.getElementById('modal-root');
    if (!modal) return;
    mount(modal, contentNode);
    modal.classList.remove('is-hidden');
  }

  function openConfirmModal({ title, message, confirmLabel = '确认', danger = false, onConfirm }) {
    const box = h(
      'div',
      { className: 'hud-panel modal-box' },
      h(
        'div',
        { className: 'modal-head' },
        h('h3', { className: 'modal-title font-hud' }, title),
        h('button', { type: 'button', className: 'icon-btn', onClick: closeModal }, '✕')
      ),
      h('p', { className: 'login-hint' }, message),
      h(
        'div',
        { className: 'modal-foot' },
        h('button', { type: 'button', className: 'btn btn-sm', onClick: closeModal }, '取消'),
        h(
          'button',
          {
            type: 'button',
            className: `btn btn-sm hud-cut-sm ${danger ? 'btn-danger-outline' : 'btn-gold'}`,
            onClick: () => {
              closeModal();
              onConfirm();
            }
          },
          confirmLabel
        )
      )
    );
    openModal(box);
  }

  function openPlayerModal(player = null) {
    const s = clientState.serverState;
    if (!s) return;
    const isEdit = Boolean(player);
    const host = isHostUser();

    const nameInput = h('input', {
      type: 'text',
      required: true,
      maxLength: 24,
      value: isEdit ? player.name : '',
      placeholder: '输入游戏 ID',
      className: 'input-field'
    });

    const eloInput = h('input', {
      type: 'number',
      min: 500,
      max: 4000,
      disabled: !host,
      value: isEdit ? String(player.elo) : '2100',
      className: 'input-field font-mono'
    });

    const roleSelect = h(
      'select',
      { className: 'select-field' },
      ...ROLES.map((r) =>
        h('option', { value: r, selected: isEdit && player.role === r }, r)
      )
    );
    if (isEdit) roleSelect.value = player.role;

    const form = h(
      'form',
      {
        className: 'stack-sm',
        onSubmit: async (e) => {
          e.preventDefault();
          const name = nameInput.value.trim();
          if (!name) return;
          const payload = {
            name,
            role: roleSelect.value
          };
          if (host) {
            payload.elo = eloInput.value;
          }
          if (isEdit) {
            payload.playerId = player.id;
            const res = await sendAction('player:edit', payload);
            if (res.ok) closeModal();
          } else {
            const res = await sendAction('player:add', payload);
            if (res.ok) closeModal();
          }
        }
      },
      h(
        'div',
        null,
        h('label', { className: 'field-label font-mono' }, 'PLAYER ID'),
        nameInput
      ),
      h(
        'div',
        { className: 'form-grid-2' },
        h(
          'div',
          null,
          h('label', { className: 'field-label font-mono' }, host ? '5E ELO' : '5E ELO (仅房主可调)'),
          eloInput
        ),
        h(
          'div',
          null,
          h('label', { className: 'field-label font-mono' }, 'ROLE'),
          roleSelect
        )
      ),
      h(
        'div',
        { className: 'modal-foot' },
        h('button', { type: 'button', className: 'btn btn-sm', onClick: closeModal }, '取消'),
        h('button', { type: 'submit', className: 'btn btn-sm btn-gold hud-cut-sm' }, isEdit ? '保存' : '添加')
      )
    );

    const box = h(
      'div',
      { className: 'hud-panel modal-box' },
      h(
        'div',
        { className: 'modal-head' },
        h('h3', { className: 'modal-title font-hud' }, isEdit ? 'EDIT PLAYER' : 'ADD PLAYER'),
        h('button', { type: 'button', className: 'icon-btn', onClick: closeModal }, '✕')
      ),
      form
    );
    openModal(box);
  }

  function openBulkImportModal() {
    const s = clientState.serverState;
    if (!s) return;
    const sampleText = s.players.map((p) => `${p.name}, ${p.elo}, ${p.role}`).join('\n');
    const textarea = h('textarea', {
      rows: 10,
      className: 'textarea-field font-mono',
      value: sampleText,
      placeholder: '每行一人：玩家ID, ELO分数, 擅长位置'
    });
    textarea.value = sampleText;

    const box = h(
      'div',
      { className: 'hud-panel modal-box modal-box-wide' },
      h(
        'div',
        { className: 'modal-head' },
        h('h3', { className: 'modal-title font-hud' }, 'IMPORT ROSTER (MAX 10)'),
        h('button', { type: 'button', className: 'icon-btn', onClick: closeModal }, '✕')
      ),
      h('p', { className: 'login-hint' }, '格式：昵称, ELO(500~4000), 位置。同名已入房玩家将自动保留身份与头像。'),
      textarea,
      h(
        'div',
        { className: 'modal-foot' },
        h('button', { type: 'button', className: 'btn btn-sm', onClick: closeModal }, '取消'),
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-sm btn-gold hud-cut-sm',
            onClick: async () => {
              const res = await sendAction('player:bulkImport', { text: textarea.value });
              if (res.ok) closeModal();
            }
          },
          '导入名单'
        )
      )
    );
    openModal(box);
  }

  function openMapPoolModal() {
    const s = clientState.serverState;
    if (!s) return;
    let tempSelected = new Set(s.activeMapIds);

    function drawModal() {
      const saveBtn = h(
        'button',
        {
          type: 'button',
          disabled: tempSelected.size !== 7,
          className: `btn btn-sm hud-cut-sm ${tempSelected.size === 7 ? 'btn-gold' : ''}`,
          onClick: async () => {
            const orderedIds = ALL_CS2_MAPS.filter((m) => tempSelected.has(m.id)).map((m) => m.id);
            const res = await sendAction('maps:setPool', { mapIds: orderedIds });
            if (res.ok) closeModal();
          }
        },
        `保存 (${tempSelected.size}/7)`
      );

      const grid = h(
        'div',
        { className: 'map-pool-grid' },
        ...ALL_CS2_MAPS.map((m) => {
          const checked = tempSelected.has(m.id);
          return h(
            'button',
            {
              type: 'button',
              className: `map-pool-item ${checked ? 'is-selected' : ''}`,
              onClick: () => {
                if (tempSelected.has(m.id)) {
                  tempSelected.delete(m.id);
                } else if (tempSelected.size < 7) {
                  tempSelected.add(m.id);
                } else {
                  showToast('BO5 需保持 7 张地图', 'warn');
                  return;
                }
                drawModal();
              }
            },
            h(
              'div',
              { className: 'vs-top-row' },
              h('span', { className: 'font-hud' }, m.name),
              h('span', { className: 'map-check-box' }, checked ? '✓' : '')
            ),
            h('div', { className: 'login-hint' }, m.cn)
          );
        })
      );

      openModal(
        h(
          'div',
          { className: 'hud-panel modal-box modal-box-wide' },
          h(
            'div',
            { className: 'modal-head' },
            h('h3', { className: 'modal-title font-hud' }, `ACTIVE DUTY MAP POOL (${tempSelected.size}/7)`),
            h('button', { type: 'button', className: 'icon-btn', onClick: closeModal }, '✕')
          ),
          grid,
          h(
            'div',
            { className: 'modal-foot modal-foot-split' },
            h(
              'button',
              {
                type: 'button',
                className: 'btn-link font-mono',
                onClick: () => {
                  tempSelected = new Set(ALL_CS2_MAPS.filter((m) => m.activeDefault).map((m) => m.id));
                  drawModal();
                }
              },
              'RESET 2026 MAJOR 7-MAP'
            ),
            h(
              'div',
              { className: 'toolbar-actions' },
              h('button', { type: 'button', className: 'btn btn-sm', onClick: closeModal }, '取消'),
              saveBtn
            )
          )
        )
      );
    }

    drawModal();
  }

  // =========================================================================
  // 7. Export Formatters (with Null-Player Defense)
  // =========================================================================
  function buildMatchAnnouncement(s) {
    const formatLine = (id, idx) => {
      const p = getPlayer(s, id);
      if (!p) return `${idx === 0 ? '[C] ' : ''}待定玩家`;
      return `${idx === 0 ? '[C] ' : ''}${p.name}(${p.elo})`;
    };

    const teamAList = s.draft.teamA.map(formatLine).join(' / ');
    const teamBList = s.draft.teamB.map(formatLine).join(' / ');

    const banLines = s.veto.bans
      .map((b) => {
        const m = getMap(b.mapId);
        return `${getTeamName(s, b.by)} BAN ${m ? m.name : b.mapId}`;
      })
      .join(' | ');

    const mapLines = s.veto.picks.map((p) => {
      const m = getMap(p.mapId);
      const { ctTeamName, tTeamName } = resolvePickSides(p, s);
      const mapTitle = m ? `${m.name} (${m.cn})` : p.mapId;
      return `MAP ${p.mapNum}: ${mapTitle} [${getTeamName(s, p.pickedBy)} PICK] | CT: ${ctTeamName} vs T: ${tTeamName}`;
    });

    if (s.veto.decider) {
      const dm = getMap(s.veto.decider.mapId);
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

  function exportMatchJSON(s) {
    const sanitizeExportPlayer = (id) => {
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
          const m = getMap(b.mapId);
          return { map: m ? m.name : b.mapId, by: getTeamName(s, b.by) };
        }),
        maps: [
          ...s.veto.picks.map((p) => {
            const m = getMap(p.mapId);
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
                  map: (getMap(s.veto.decider.mapId) || {}).name || s.veto.decider.mapId,
                  decider: true,
                  sideMode: s.veto.decider.sideMode
                }
              ]
            : [])
        ]
      }
    };
    copyTextToClipboard(JSON.stringify(payload, null, 2), '已复制对阵 JSON');
  }

  // =========================================================================
  // 8. Broadcast HUD Phase Renderers
  // =========================================================================
  function renderHeader() {
    const stepper = document.getElementById('phase-stepper');
    const userArea = document.getElementById('header-user-area');
    const s = clientState.serverState;
    const currentPhase = s ? s.phase : 'login';

    const tabs = [
      { id: 'login', code: '01', label: '进入房间' },
      { id: 'lobby', code: '02', label: '房间大厅' },
      { id: 'draft', code: '03', label: '5EPL 选人' },
      { id: 'veto', code: '04', label: 'BO5 BP' },
      { id: 'summary', code: '05', label: '对阵总览' }
    ];

    const host = isHostUser();

    mount(
      stepper,
      ...tabs.map((t) => {
        const active = t.id === currentPhase;
        const done =
          (t.id === 'login' && Boolean(s)) ||
          (t.id === 'draft' && Boolean(s && s.draft.completed)) ||
          (t.id === 'veto' && Boolean(s && s.veto.completed));
        const clickable = Boolean(s && t.id !== 'login' && host);
        const cls = `phase-tab ${active ? 'is-active' : done ? 'is-done' : ''}`;
        return h(
          'button',
          {
            type: 'button',
            className: cls,
            disabled: !clickable && !active,
            title: !s ? '请先进入房间' : host ? `切换到${t.label}` : '由房主控制阶段推进',
            onClick: () => {
              if (!clickable) return;
              sendAction('phase:set', { phase: t.id });
            }
          },
          h('span', { className: 'phase-tab-code font-mono' }, done && !active ? '✓' : t.code),
          h('span', null, t.label)
        );
      })
    );

    if (!s) {
      mount(userArea, h('span', { className: 'standby-pill font-mono' }, 'STANDBY'));
      return;
    }

    const roleMeta = {
      host: { label: '房主 / 裁判', cls: 'role-host' },
      captainA: { label: '队长 A', cls: 'role-captainA' },
      captainB: { label: '队长 B', cls: 'role-captainB' },
      player: { label: '房间队员', cls: 'role-player' },
      spectator: { label: '观战席', cls: 'role-spectator' }
    };
    const rm = roleMeta[clientState.role] || roleMeta.spectator;

    const myPlayer = s.players.find((p) => p.ownerUserId === clientState.userId);
    const displayEntity = myPlayer || {
      name: clientState.form.nickname || 'USER',
      color: clientState.form.avatarColor,
      avatarUrl: clientState.form.avatarUrl
    };

    const dotCls = clientState.connected
      ? 'is-online'
      : clientState.reconnecting
      ? 'is-reconnecting'
      : '';
    const liveLabel = clientState.connected
      ? `LIVE · ${s.onlineCount || 1}在线`
      : '重连中';

    mount(
      userArea,
      h(
        'div',
        { className: 'live-badge font-mono', title: '当前房间实时联机状态' },
        h('span', { className: `status-dot ${dotCls}` }),
        h('span', null, liveLabel)
      ),
      h('span', { className: `role-pill font-hud ${rm.cls}` }, rm.label),
      h(
        'div',
        { className: 'user-chip' },
        renderAvatarNode(displayEntity, 'avatar-sm'),
        h(
          'div',
          { className: 'user-chip-meta' },
          h('span', { className: 'user-chip-name truncate' }, displayEntity.name),
          h('span', { className: 'user-chip-room font-mono' }, `#${s.roomId}`)
        )
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'exit-btn font-mono',
          title: '退出当前房间',
          onClick: handleExitRoom
        },
        'EXIT'
      )
    );
  }

  // --- PHASE 1: Room Entry (Partial Avatar Preview Update Keeps Form Inputs Intact) ---
  function refreshLoginAvatarPreview() {
    const previewWrap = document.getElementById('login-avatar-preview');
    const clearWrap = document.getElementById('login-avatar-clear-wrap');
    if (previewWrap) {
      mount(
        previewWrap,
        renderAvatarNode(
          {
            name: clientState.form.nickname || 'P',
            color: clientState.form.avatarColor,
            avatarUrl: clientState.form.avatarUrl
          },
          'avatar-lg'
        )
      );
    }
    if (clearWrap) {
      if (clientState.form.avatarUrl) {
        mount(
          clearWrap,
          h(
            'button',
            {
              type: 'button',
              className: 'btn-link font-mono',
              onClick: () => {
                clientState.form.avatarUrl = '';
                refreshLoginAvatarPreview();
              }
            },
            '清除头像'
          )
        );
      } else {
        clearWrap.replaceChildren();
      }
    }
    document.querySelectorAll('[data-swatch-color]').forEach((btn) => {
      const c = btn.dataset.swatchColor;
      const active = !clientState.form.avatarUrl && clientState.form.avatarColor === c;
      btn.classList.toggle('is-selected', active);
    });
  }

  function renderLoginPhase() {
    const roomInput = h('input', {
      id: 'entry-room-id',
      type: 'text',
      required: true,
      maxLength: 24,
      value: clientState.form.roomId,
      placeholder: '例如：CS2-A7K9M2',
      className: 'input-field font-mono input-upper',
      onInput: (e) => {
        clientState.form.roomId = e.target.value;
      }
    });

    const passInput = h('input', {
      id: 'entry-room-pass',
      type: clientState.form.showPassword ? 'text' : 'password',
      required: true,
      maxLength: 64,
      value: clientState.form.roomPassword,
      placeholder: '4~64 位房间密码（不存在则自动建房）',
      className: 'input-field font-mono',
      onInput: (e) => {
        clientState.form.roomPassword = e.target.value;
      }
    });

    const togglePassBtn = h(
      'button',
      {
        type: 'button',
        className: 'input-addon-btn font-mono',
        onClick: () => {
          clientState.form.showPassword = !clientState.form.showPassword;
          passInput.type = clientState.form.showPassword ? 'text' : 'password';
          togglePassBtn.textContent = clientState.form.showPassword ? '隐藏' : '显示';
        }
      },
      clientState.form.showPassword ? '隐藏' : '显示'
    );

    const nickInput = h('input', {
      id: 'entry-nickname',
      type: 'text',
      required: true,
      maxLength: 24,
      value: clientState.form.nickname,
      placeholder: '输入你的 CS2 ID',
      className: 'input-field',
      onInput: (e) => {
        clientState.form.nickname = e.target.value;
        refreshLoginAvatarPreview();
      }
    });

    const fileInput = h('input', {
      id: 'avatar-file-input',
      type: 'file',
      accept: 'image/png,image/jpeg,image/webp',
      className: 'is-hidden',
      onChange: async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
          clientState.form.avatarUrl = await compressAvatarFile(file);
          refreshLoginAvatarPreview();
          showToast('头像已压缩并更新', 'success');
        } catch (err) {
          showToast(err.message || '头像处理失败', 'warn');
        } finally {
          e.target.value = '';
        }
      }
    });

    const previewBox = h(
      'div',
      { id: 'login-avatar-preview' },
      renderAvatarNode(
        {
          name: clientState.form.nickname || 'P',
          color: clientState.form.avatarColor,
          avatarUrl: clientState.form.avatarUrl
        },
        'avatar-lg'
      )
    );

    const clearWrap = h('span', { id: 'login-avatar-clear-wrap' });

    const swatchRow = h(
      'div',
      { className: 'swatch-row' },
      ...AVATAR_PRESETS.map((p) => {
        const active = !clientState.form.avatarUrl && clientState.form.avatarColor === p.color;
        return h('button', {
          type: 'button',
          title: p.label,
          dataset: { swatchColor: p.color },
          className: `swatch-btn ${getColorClass(p.color)} ${active ? 'is-selected' : ''}`,
          onClick: () => {
            clientState.form.avatarColor = p.color;
            clientState.form.avatarUrl = '';
            refreshLoginAvatarPreview();
          }
        });
      })
    );

    const card = h(
      'div',
      { className: 'hud-panel hud-panel-gold login-card' },
      h(
        'div',
        { className: 'login-head' },
        h(
          'div',
          null,
          h('div', { className: 'login-title font-hud' }, 'CS2 MATCHROOM'),
          h('div', { className: 'login-sub font-mono' }, 'REALTIME 5EPL DRAFT · MAJOR BO5')
        ),
        h('span', { className: 'tag-5v5 font-mono' }, '5V5')
      ),
      h(
        'form',
        { id: 'room-entry-form', className: 'login-form', onSubmit: handleEnterRoomSubmit },
        clientState.invitedRoomMode
          ? h(
              'div',
              { className: 'invite-banner' },
              `你正在通过邀请链接加入房间 #${clientState.form.roomId}，请输入房主分享的密码并填写你的游戏 ID。`
            )
          : null,
        h(
          'div',
          { className: 'profile-box' },
          h(
            'div',
            { className: 'avatar-picker-row' },
            previewBox,
            h(
              'div',
              { className: 'avatar-controls' },
              h(
                'div',
                { className: 'upload-row' },
                h('label', { className: 'upload-label' }, '上传头像', fileInput),
                clearWrap
              ),
              swatchRow
            )
          ),
          h(
            'div',
            null,
            h('label', { className: 'field-label font-mono', htmlFor: 'entry-nickname' }, 'PLAYER ID / 昵称'),
            nickInput
          )
        ),
        h(
          'div',
          { className: 'stack-sm' },
          h(
            'div',
            null,
            h(
              'div',
              { className: 'field-row-head' },
              h('label', { className: 'field-label font-mono', htmlFor: 'entry-room-id' }, 'ROOM ID / 房间号'),
              h(
                'button',
                {
                  type: 'button',
                  className: 'btn-link font-mono',
                  onClick: () => {
                    clientState.invitedRoomMode = false;
                    clientState.form.roomId = generateRoomCode();
                    roomInput.value = clientState.form.roomId;
                  }
                },
                '随机房号'
              )
            ),
            roomInput
          ),
          h(
            'div',
            null,
            h(
              'div',
              { className: 'field-row-head' },
              h('label', { className: 'field-label font-mono', htmlFor: 'entry-room-pass' }, 'PASSWORD / 房间密码'),
              h(
                'button',
                {
                  type: 'button',
                  className: 'btn-link font-mono',
                  onClick: () => {
                    const pwd = generateRoomPassword();
                    clientState.form.roomPassword = pwd;
                    clientState.form.showPassword = true;
                    passInput.value = pwd;
                    passInput.type = 'text';
                    togglePassBtn.textContent = '隐藏';
                    showToast('已生成随机房间密码，建房后可一键复制群邀请', 'info');
                  }
                },
                '随机密码'
              )
            ),
            h('div', { className: 'input-with-addon' }, passInput, togglePassBtn)
          )
        ),
        h(
          'div',
          { className: 'login-hint' },
          '输入尚不存在的房间号将自动创建房间并成为房主/裁判；输入已有房间号及密码即可实时同步加入。'
        ),
        h(
          'button',
          {
            type: 'submit',
            disabled: clientState.entering,
            className: 'btn btn-gold hud-cut font-hud login-submit'
          },
          clientState.entering ? 'CONNECTING...' : 'ENTER MATCHROOM →'
        )
      )
    );

    setTimeout(refreshLoginAvatarPreview, 0);
    return h('div', { className: 'login-stage' }, card);
  }

  // --- PHASE 2: Lobby ---
  function renderLobbyPhase(s) {
    const host = isHostUser();
    const capA = getPlayer(s, s.captains.A);
    const capB = getPlayer(s, s.captains.B);
    const ready = s.players.length === 10 && capA && capB && capA.id !== capB.id;

    const titleEl = h('input', {
      type: 'text',
      maxLength: 60,
      value: s.room.title,
      readOnly: !host,
      disabled: !host,
      className: 'title-input font-hud',
      onBlur: (e) => {
        if (host && e.target.value.trim() && e.target.value.trim() !== s.room.title) {
          sendAction('room:updateMeta', { title: e.target.value.trim() });
        }
      },
      onKeydown: (e) => {
        if (e.key === 'Enter') e.target.blur();
      }
    });

    const teamAInput = h('input', {
      type: 'text',
      maxLength: 28,
      value: s.room.teamAName,
      readOnly: !host,
      disabled: !host,
      className: 'team-name-input is-a font-hud',
      onBlur: (e) => {
        if (host && e.target.value.trim() !== s.room.teamAName) {
          sendAction('room:updateMeta', { teamAName: e.target.value.trim() });
        }
      },
      onKeydown: (e) => {
        if (e.key === 'Enter') e.target.blur();
      }
    });

    const teamBInput = h('input', {
      type: 'text',
      maxLength: 28,
      value: s.room.teamBName,
      readOnly: !host,
      disabled: !host,
      className: 'team-name-input is-b font-hud',
      onBlur: (e) => {
        if (host && e.target.value.trim() !== s.room.teamBName) {
          sendAction('room:updateMeta', { teamBName: e.target.value.trim() });
        }
      },
      onKeydown: (e) => {
        if (e.key === 'Enter') e.target.blur();
      }
    });

    const inviteUrl = `${window.location.origin}/?room=${encodeURIComponent(s.roomId)}`;
    const toolbarButtons = [
      h(
        'button',
        {
          type: 'button',
          className: 'btn btn-sm font-mono',
          onClick: () => copyTextToClipboard(inviteUrl, '已复制房间直达链接（不含密码）')
        },
        '复制邀请链接'
      )
    ];

    if (clientState.enteredPasswordCache) {
      toolbarButtons.push(
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-sm font-mono',
            onClick: () => {
              const txt = `CS2 内战房间已开启\n点击加入：${inviteUrl}\n房间号：${s.roomId}\n密码：${clientState.enteredPasswordCache}`;
              copyTextToClipboard(txt, '已复制群邀请文案（含链接与密码）');
            }
          },
          '复制群邀请'
        )
      );
    }

    if (host) {
      toolbarButtons.push(
        h(
          'button',
          { type: 'button', className: 'btn btn-sm font-mono', onClick: openMapPoolModal },
          `MAP POOL (${s.activeMapIds.length}/7)`
        ),
        h(
          'button',
          { type: 'button', className: 'btn btn-sm font-mono', onClick: openBulkImportModal },
          '批量导入'
        ),
        s.players.length < 10
          ? h(
              'button',
              {
                type: 'button',
                className: 'btn btn-sm font-mono',
                onClick: () => sendAction('player:fillDemo')
              },
              '补满 10 人'
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-sm btn-gold-outline',
            onClick: () => openPlayerModal(null)
          },
          '+ 添加玩家'
        )
      );
    }

    const vsCard = h(
      'div',
      { className: 'hud-panel' },
      h(
        'div',
        { className: 'panel-bar' },
        h(
          'div',
          { className: 'panel-bar-left' },
          h('span', { className: 'room-badge font-mono' }, `#${s.roomId}`),
          titleEl
        ),
        h('div', { className: 'toolbar-actions' }, ...toolbarButtons)
      ),
      h(
        'div',
        { className: 'vs-grid' },
        h(
          'div',
          { className: 'vs-col-a' },
          h(
            'div',
            { className: 'vs-top-row' },
            h('span', { className: 'cap-tag-a font-mono' }, 'CAPTAIN A // BLUE'),
            h(
              'span',
              { className: 'order-chip font-mono' },
              `${s.room.firstPickTeam === 'A' ? '1ST PICK' : '2ND PICK'} · ${s.room.firstVetoTeam === 'A' ? '1ST BAN' : '2ND BAN'}`
            )
          ),
          teamAInput,
          h(
            'div',
            { className: 'vs-bottom-row' },
            h('span', null, capA ? `★ ${capA.name}` : '未指定队长 A'),
            capA ? h('span', { className: 'elo-gold font-mono' }, `${capA.elo} ELO`) : null
          )
        ),
        h(
          'div',
          { className: 'vs-col-mid' },
          h(
            'button',
            {
              type: 'button',
              disabled: !host || s.draft.started,
              className: 'coin-btn',
              onClick: () => {
                clientState.coinAnimating = true;
                render();
                setTimeout(() => {
                  clientState.coinAnimating = false;
                  const disc = document.getElementById('coin-disc-icon');
                  if (disc) disc.classList.remove('animate-coin');
                }, 760);
                sendAction('coin:flip');
              }
            },
            h(
              'span',
              {
                id: 'coin-disc-icon',
                className: `coin-disc font-hud ${clientState.coinAnimating ? 'animate-coin' : ''}`
              },
              'VS'
            ),
            h('span', { className: 'font-hud' }, clientState.coinAnimating ? 'TOSSING...' : '抛硬币决先手')
          ),
          h(
            'div',
            { className: 'swap-grid' },
            h(
              'button',
              {
                type: 'button',
                disabled: !host || s.draft.started,
                className: 'btn btn-sm font-mono',
                onClick: () => sendAction('order:swap', { target: 'pick' })
              },
              '换选人先手'
            ),
            h(
              'button',
              {
                type: 'button',
                disabled: !host || s.veto.started,
                className: 'btn btn-sm font-mono',
                onClick: () => sendAction('order:swap', { target: 'veto' })
              },
              '换 BP 先手'
            )
          ),
          s.room.coinResult
            ? h('div', { className: 'coin-result-note font-mono' }, s.room.coinResult)
            : null,
          h(
            'button',
            {
              type: 'button',
              disabled: !host || !ready,
              className: `btn hud-cut-sm font-hud ${ready && host ? 'btn-gold' : ''}`,
              onClick: () => sendAction('draft:start')
            },
            host
              ? ready
                ? 'START 5EPL DRAFT →'
                : `需满 10 人并指定双队长 (${s.players.length}/10)`
              : '等待房主开启 5EPL 选人'
          )
        ),
        h(
          'div',
          { className: 'vs-col-b' },
          h(
            'div',
            { className: 'vs-top-row' },
            h('span', { className: 'cap-tag-b font-mono' }, 'CAPTAIN B // AMBER'),
            h(
              'span',
              { className: 'order-chip font-mono' },
              `${s.room.firstPickTeam === 'B' ? '1ST PICK' : '2ND PICK'} · ${s.room.firstVetoTeam === 'B' ? '1ST BAN' : '2ND BAN'}`
            )
          ),
          teamBInput,
          h(
            'div',
            { className: 'vs-bottom-row' },
            h('span', null, capB ? `★ ${capB.name}` : '未指定队长 B'),
            capB ? h('span', { className: 'elo-gold font-mono' }, `${capB.elo} ELO`) : null
          )
        )
      )
    );

    const rosterCard = h(
      'div',
      { className: 'hud-panel' },
      h(
        'div',
        { className: 'panel-bar' },
        h('div', { className: 'font-hud' }, `LOBBY PLAYERS (${s.players.length} / 10)`),
        h(
          'div',
          { className: 'font-mono login-hint' },
          `在线 ${s.onlineCount || 0} 人 · 观战席 ${s.spectatorCount || 0} 人`
        )
      ),
      h(
        'div',
        { className: 'players-grid' },
        ...s.players.map((p, idx) => {
          const isCapA = s.captains.A === p.id;
          const isCapB = s.captains.B === p.id;
          const isMe = Boolean(p.ownerUserId && p.ownerUserId === clientState.userId);
          const canEditThis = host || isMe;
          const tier = getEloTier(p.elo);

          return h(
            'div',
            { className: `player-row ${isCapA ? 'is-cap-a' : isCapB ? 'is-cap-b' : ''}` },
            h(
              'div',
              { className: 'player-left' },
              h('span', { className: 'player-idx font-mono' }, String(idx + 1).padStart(2, '0')),
              h('span', {
                className: `status-dot ${p.online ? 'is-online' : ''}`,
                title: p.online ? '玩家已联机在线' : p.ownerUserId ? '玩家离线' : '未认领槽位'
              }),
              renderAvatarNode(p, 'avatar-md'),
              h(
                'div',
                { className: 'player-info' },
                h(
                  'div',
                  { className: 'player-name-line' },
                  h('span', { className: 'player-name truncate' }, p.name),
                  isMe ? h('span', { className: 'self-badge font-mono' }, 'YOU') : null,
                  isCapA ? h('span', { className: 'cap-badge-a font-hud' }, 'CAP A') : null,
                  isCapB ? h('span', { className: 'cap-badge-b font-hud' }, 'CAP B') : null
                ),
                h('div', { className: 'player-sub font-mono' }, p.role)
              )
            ),
            h(
              'div',
              { className: 'player-right' },
              h(
                'div',
                { className: 'elo-pair' },
                h('span', { className: `tier-badge font-hud ${tier.cls}` }, tier.label),
                h('span', { className: 'elo-val font-mono' }, String(p.elo))
              ),
              host
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: `cap-pick-btn for-a font-hud ${isCapA ? 'is-active' : ''}`,
                      onClick: () => sendAction('captain:set', { slot: 'A', playerId: p.id })
                    },
                    '队长A'
                  )
                : null,
              host
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: `cap-pick-btn for-b font-hud ${isCapB ? 'is-active' : ''}`,
                      onClick: () => sendAction('captain:set', { slot: 'B', playerId: p.id })
                    },
                    '队长B'
                  )
                : null,
              canEditThis
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'icon-btn',
                      title: '编辑玩家信息',
                      onClick: () => openPlayerModal(p)
                    },
                    '✎'
                  )
                : null,
              host
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'icon-btn is-danger',
                      title: '移除玩家',
                      onClick: () =>
                        openConfirmModal({
                          title: '移除玩家确认',
                          message: `确定要将「${p.name}」移出当前房间名单吗？如已开始选人或 BP，进度将被重置。`,
                          confirmLabel: '确认移除',
                          danger: true,
                          onConfirm: () => sendAction('player:remove', { playerId: p.id })
                        })
                    },
                    '✕'
                  )
                : null
            )
          );
        })
      ),
      s.spectators && s.spectators.length
        ? h(
            'div',
            { className: 'spectators-strip font-mono' },
            h('span', null, '观战席：'),
            ...s.spectators.map((sp) =>
              h('span', { className: 'spec-pill' }, `${sp.online ? '● ' : ''}${sp.name}`)
            )
          )
        : null
    );

    return h('div', { className: 'stack-md' }, vsCard, rosterCard);
  }

  // --- PHASE 3: 5EPL Captain Snake Draft ---
  function renderDraftPhase(s) {
    const host = isHostUser();
    const turnTeam = s.draft.completed ? null : getDraftTurnTeam(s, s.draft.stepIndex);
    const pool = getDraftPool(s);
    const avgA = calcAvgElo(s, s.draft.teamA);
    const avgB = calcAvgElo(s, s.draft.teamB);

    const renderTeamColumn = (teamKey, ids, avgElo) => {
      const isA = teamKey === 'A';
      const isTurn = turnTeam === teamKey;
      const panelCls = `hud-panel ${isA ? 'hud-panel-ct' : 'hud-panel-t'} ${
        isTurn ? (isA ? 'hud-panel-turn-a' : 'hud-panel-turn-b') : ''
      }`;

      return h(
        'div',
        { className: panelCls },
        h(
          'div',
          { className: 'team-col-head' },
          h(
            'div',
            null,
            h(
              'div',
              { className: `team-col-sub font-mono ${isA ? 'text-ct' : 'text-t'}` },
              `${isA ? 'TEAM A' : 'TEAM B'}${isTurn ? ' · PICKING' : ''}`
            ),
            h('div', { className: 'team-col-title font-hud' }, getTeamName(s, teamKey))
          ),
          h(
            'div',
            null,
            h('div', { className: 'team-avg-label font-mono' }, 'AVG ELO'),
            h('div', { className: 'team-avg-num font-hud' }, String(avgElo))
          )
        ),
        h(
          'div',
          { className: 'slot-list' },
          ...[0, 1, 2, 3, 4].map((idx) => {
            const pid = ids[idx];
            const p = pid ? getPlayer(s, pid) : null;
            if (!p) {
              return h(
                'div',
                { className: 'slot-item slot-waiting font-mono' },
                h('span', null, `SLOT 0${idx + 1}`),
                h('span', null, 'WAITING...')
              );
            }
            const tier = getEloTier(p.elo);
            return h(
              'div',
              { className: 'slot-item' },
              h(
                'div',
                { className: 'player-left' },
                renderAvatarNode(p, 'avatar-md', idx === 0 ? '★' : null),
                h(
                  'div',
                  { className: 'player-info' },
                  h('div', { className: 'player-name truncate' }, `${idx === 0 ? '★ ' : ''}${p.name}`),
                  h('div', { className: 'player-sub font-mono' }, p.role)
                )
              ),
              h(
                'div',
                { className: 'elo-pair' },
                h('span', { className: `tier-badge font-hud ${tier.cls}` }, tier.label),
                h('span', { className: 'elo-val font-mono' }, String(p.elo))
              )
            );
          })
        )
      );
    };

    const topPanel = h(
      'div',
      { className: 'hud-panel draft-header-panel' },
      h(
        'div',
        { className: 'draft-header-top' },
        h(
          'div',
          { className: 'draft-status-wrap' },
          h('div', { className: 'draft-badge font-hud hud-cut-sm' }, '5EPL DRAFT'),
          s.draft.completed
            ? h('div', { className: 'draft-headline font-hud text-pick' }, 'ROSTERS LOCKED // 5V5 READY')
            : h(
                'div',
                { className: 'draft-headline font-hud' },
                `PICK #${s.draft.stepIndex + 1} · `,
                h(
                  'span',
                  { className: turnTeam === 'A' ? 'text-ct' : 'text-t' },
                  getTeamName(s, turnTeam)
                )
              )
        ),
        h(
          'div',
          { className: 'draft-controls' },
          !s.draft.completed
            ? [
                h(
                  'div',
                  { className: 'timer-box' },
                  h(
                    'span',
                    {
                      id: 'draft-timer-value',
                      className: `timer-val font-hud ${s.draft.timerSec <= 10 ? 'timer-danger' : ''}`
                    },
                    `00:${String(s.draft.timerSec).padStart(2, '0')}`
                  ),
                  host
                    ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'timer-toggle-btn font-mono',
                          onClick: () => sendAction('draft:timerToggle')
                        },
                        s.draft.timerRunning ? 'PAUSE' : 'START'
                      )
                    : null
                ),
                host
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'btn btn-sm font-mono',
                        onClick: () => sendAction('draft:autoComplete')
                      },
                      'AUTO PICK'
                    )
                  : null
              ]
            : host
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-gold hud-cut-sm font-hud',
                  onClick: () => sendAction('veto:start')
                },
                'PROCEED TO BO5 VETO →'
              )
            : null,
          host
            ? h(
                'button',
                {
                  type: 'button',
                  disabled: !s.draft.history.length,
                  className: 'btn btn-sm font-mono',
                  onClick: () => sendAction('draft:undo')
                },
                'UNDO'
              )
            : null
        )
      ),
      h(
        'div',
        { className: 'draft-seq-grid' },
        ...DRAFT_SEQUENCE.map((_, idx) => {
          const t = getDraftTurnTeam(s, idx);
          const done = idx < s.draft.stepIndex;
          const curr = idx === s.draft.stepIndex && !s.draft.completed;
          const cellCls = curr
            ? t === 'A'
              ? 'is-curr-a'
              : 'is-curr-b'
            : done
            ? 'is-done'
            : t === 'A'
            ? 'is-a'
            : 'is-b';
          return h(
            'div',
            { className: `seq-cell font-mono ${cellCls}` },
            `#${idx + 1} ${t === 'A' ? 'TEAM A' : 'TEAM B'}`
          );
        })
      )
    );

    const poolCard = h(
      'div',
      { className: 'hud-panel' },
      h(
        'div',
        { className: 'panel-bar' },
        h('span', { className: 'font-hud' }, `PLAYER POOL (${pool.length})`),
        h('span', { className: 'font-mono login-hint' }, '1-2-2-2-1 SNAKE')
      ),
      pool.length
        ? h(
            'div',
            { className: 'slot-list' },
            ...[...pool]
              .sort((a, b) => b.elo - a.elo)
              .map((p) => {
                const allowed = Boolean(turnTeam && canActAs(turnTeam));
                const tier = getEloTier(p.elo);
                const hoverCls = allowed ? (turnTeam === 'A' ? 'allow-a' : 'allow-b') : '';
                return h(
                  'button',
                  {
                    type: 'button',
                    disabled: !allowed,
                    className: `pool-btn ${hoverCls}`,
                    onClick: () => {
                      if (allowed) sendAction('draft:pick', { playerId: p.id });
                    }
                  },
                  h(
                    'div',
                    { className: 'player-left' },
                    renderAvatarNode(p, 'avatar-md'),
                    h(
                      'div',
                      { className: 'player-info' },
                      h('div', { className: 'player-name truncate' }, p.name),
                      h('div', { className: 'player-sub font-mono' }, p.role)
                    )
                  ),
                  h(
                    'div',
                    { className: 'elo-pair' },
                    h('span', { className: `tier-badge font-hud ${tier.cls}` }, tier.label),
                    h('span', { className: 'elo-val elo-gold font-mono' }, String(p.elo))
                  )
                );
              })
          )
        : h(
            'div',
            { className: 'draft-done-box' },
            h('div', { className: 'font-hud text-pick' }, 'DRAFT COMPLETE'),
            h('div', { className: 'font-mono login-hint' }, `ELO DIFF: ${Math.abs(avgA - avgB)}`),
            host
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'btn btn-gold hud-cut-sm font-hud',
                    onClick: () => sendAction('veto:start')
                  },
                  'START BO5 MAP VETO →'
                )
              : h('div', { className: 'login-hint font-mono' }, '等待房主进入 BO5 地图 BP')
          )
    );

    return h(
      'div',
      { className: 'stack-md' },
      topPanel,
      h(
        'div',
        { className: 'draft-board' },
        renderTeamColumn('A', s.draft.teamA, avgA),
        poolCard,
        renderTeamColumn('B', s.draft.teamB, avgB)
      )
    );
  }

  // --- PHASE 4: Major BO5 7-Pillar Map Veto ---
  function renderVetoPhase(s) {
    const host = isHostUser();
    const currStep = BO5_VETO_STEPS[s.veto.stepIndex] || null;
    const activeTeam = currStep ? getVetoTeam(s, currStep.team) : null;
    const pending = s.veto.awaitingSide;

    const statusBadge = s.veto.completed
      ? h('span', { className: 'font-hud text-pick' }, 'VETO COMPLETE')
      : pending
      ? h(
          'span',
          { className: 'map-tag tag-gold font-hud' },
          `${getTeamName(s, pending.sidePicker)} SIDE PICK · MAP ${pending.mapNum}`
        )
      : currStep
      ? [
          h(
            'span',
            { className: `font-hud ${activeTeam === 'A' ? 'text-ct' : 'text-t'}` },
            getTeamName(s, activeTeam)
          ),
          h(
            'span',
            { className: `map-tag font-hud ${currStep.type === 'BAN' ? 'tag-ban' : 'tag-pick'}` },
            currStep.type === 'BAN' ? 'BAN MAP' : `PICK MAP ${currStep.mapNum}`
          )
        ]
      : null;

    const topBar = h(
      'div',
      { className: 'hud-panel' },
      h(
        'div',
        { className: 'panel-bar' },
        h(
          'div',
          { className: 'toolbar-actions' },
          h('span', { className: 'font-hud text-ct' }, s.room.teamAName),
          h('span', { className: 'room-badge font-hud' }, 'BO5'),
          h('span', { className: 'font-hud text-t' }, s.room.teamBName)
        ),
        h('div', { className: 'toolbar-actions' }, statusBadge),
        h(
          'div',
          { className: 'toolbar-actions' },
          host
            ? h(
                'button',
                {
                  type: 'button',
                  disabled: !(s.veto.history.length || pending),
                  className: 'btn btn-sm font-mono',
                  onClick: () => sendAction('veto:undo')
                },
                'UNDO'
              )
            : null,
          s.veto.completed && host
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-sm btn-gold hud-cut-sm font-hud',
                  onClick: () => sendAction('phase:set', { phase: 'summary' })
                },
                'MATCH SHEET →'
              )
            : null
        )
      ),
      h(
        'div',
        { className: 'veto-steps-bar' },
        ...BO5_VETO_STEPS.map((st, idx) => {
          const t = getVetoTeam(s, st.team);
          const isDone = idx < s.veto.stepIndex;
          const isCurr = idx === s.veto.stepIndex && !s.veto.completed;
          return h(
            'div',
            { className: `veto-step-cell ${isCurr ? 'is-curr' : isDone ? 'is-done' : ''}` },
            h('div', { className: `font-mono ${st.type === 'BAN' ? 'text-ban' : 'text-pick'}` }, st.label),
            h('div', { className: `font-hud truncate ${t === 'A' ? 'text-ct' : 'text-t'}` }, getTeamName(s, t))
          );
        }),
        h(
          'div',
          { className: `veto-step-cell ${s.veto.decider ? 'is-decider-ready' : ''}` },
          h('div', { className: 'font-mono text-gold' }, 'MAP 5'),
          h('div', { className: 'font-hud' }, 'DECIDER')
        )
      )
    );

    let sideBanner = null;
    if (pending) {
      const pendingMap = getMap(pending.mapId);
      const canSide = canActAs(pending.sidePicker);
      sideBanner = h(
        'div',
        { className: 'hud-panel side-pick-banner' },
        h(
          'div',
          null,
          h(
            'div',
            { className: 'font-mono text-gold' },
            `MAP ${pending.mapNum} · ${pendingMap ? `${pendingMap.name} (${pendingMap.cn})` : pending.mapId}`
          ),
          h(
            'div',
            { className: 'font-hud draft-headline' },
            h(
              'span',
              { className: pending.sidePicker === 'A' ? 'text-ct' : 'text-t' },
              getTeamName(s, pending.sidePicker)
            ),
            ' 选择开局阵营'
          )
        ),
        h(
          'div',
          { className: 'side-pick-actions' },
          h(
            'button',
            {
              type: 'button',
              disabled: !canSide,
              className: 'btn btn-ct hud-cut-sm font-hud',
              onClick: () => sendAction('veto:side', { side: 'CT' })
            },
            'START CT (反恐精英)'
          ),
          h(
            'button',
            {
              type: 'button',
              disabled: !canSide,
              className: 'btn btn-t hud-cut-sm font-hud',
              onClick: () => sendAction('veto:side', { side: 'T' })
            },
            'START T (恐怖分子)'
          )
        )
      );
    }

    const pillars = h(
      'div',
      { className: 'map-pillars-grid' },
      ...s.activeMapIds.map((mapId) => {
        const m = getMap(mapId) || { id: mapId, name: mapId, cn: '' };
        const { status, data } = getMapVetoStatus(s, mapId);
        const canActCurr = Boolean(activeTeam && canActAs(activeTeam));
        const clickable = status === 'AVAILABLE' && !pending && !s.veto.completed && canActCurr;

        let stateCls = '';
        let topTag = h('span', { className: 'font-mono login-hint' }, m.id);
        let bottomNode = null;

        if (status === 'BANNED') {
          stateCls = 'is-banned';
          topTag = h('span', { className: 'map-tag tag-ban font-hud' }, 'BANNED');
          bottomNode = h(
            'div',
            { className: 'map-bottom' },
            h('div', { className: 'font-hud text-ban' }, 'REMOVED BY'),
            h('div', { className: 'font-hud truncate' }, getTeamName(s, data.by))
          );
        } else if (status === 'PICKED') {
          stateCls = 'is-picked';
          const { ctTeamName, tTeamName } = resolvePickSides(data, s);
          topTag = h('span', { className: 'map-tag tag-pick font-hud' }, `MAP ${data.mapNum}`);
          bottomNode = h(
            'div',
            { className: 'map-bottom font-mono' },
            h('div', { className: 'text-pick truncate' }, `PICK: ${getTeamName(s, data.pickedBy)}`),
            h('div', { className: 'text-ct truncate' }, `CT: ${ctTeamName}`),
            h('div', { className: 'text-t truncate' }, `T: ${tTeamName}`)
          );
        } else if (status === 'AWAITING_SIDE') {
          stateCls = 'is-awaiting';
          topTag = h('span', { className: 'map-tag tag-gold font-hud' }, `MAP ${data.mapNum}`);
          bottomNode = h(
            'div',
            { className: 'map-bottom' },
            h('div', { className: 'font-mono text-gold' }, 'SELECTING SIDE...')
          );
        } else if (status === 'DECIDER') {
          stateCls = 'is-decider';
          topTag = h('span', { className: 'map-tag tag-gold font-hud' }, 'MAP 5 · DECIDER');
          bottomNode = h(
            'div',
            { className: 'map-bottom' },
            h(
              'div',
              { className: 'decider-side-grid' },
              h(
                'button',
                {
                  type: 'button',
                  disabled: !host,
                  className: `decider-btn font-mono ${data.sideMode === 'KNIFE' ? 'is-knife' : ''}`,
                  onClick: (e) => {
                    e.stopPropagation();
                    sendAction('veto:deciderSide', { mode: 'KNIFE' });
                  }
                },
                '拼刀'
              ),
              h(
                'button',
                {
                  type: 'button',
                  disabled: !host,
                  className: `decider-btn font-mono ${data.sideMode === 'A_CT' ? 'is-act' : ''}`,
                  onClick: (e) => {
                    e.stopPropagation();
                    sendAction('veto:deciderSide', { mode: 'A_CT' });
                  }
                },
                'A CT'
              ),
              h(
                'button',
                {
                  type: 'button',
                  disabled: !host,
                  className: `decider-btn font-mono ${data.sideMode === 'A_T' ? 'is-bct' : ''}`,
                  onClick: (e) => {
                    e.stopPropagation();
                    sendAction('veto:deciderSide', { mode: 'A_T' });
                  }
                },
                'B CT'
              )
            )
          );
        } else {
          bottomNode = h(
            'div',
            { className: 'map-bottom' },
            h(
              'div',
              { className: 'vs-top-row' },
              h('span', { className: 'font-mono login-hint' }, 'OPEN'),
              clickable && currStep
                ? h(
                    'span',
                    {
                      className: `map-tag font-hud ${
                        currStep.type === 'BAN' ? 'tag-open-ban' : 'tag-open-pick'
                      }`
                    },
                    currStep.type
                  )
                : null
            )
          );
        }

        const TagType = clickable ? 'button' : 'div';
        return h(
          TagType,
          {
            ...(clickable ? { type: 'button', onClick: () => sendAction('veto:map', { mapId: m.id }) } : {}),
            className: `map-pillar map-bg-${m.id} ${stateCls} ${clickable ? 'is-clickable' : ''}`
          },
          status === 'BANNED' ? h('div', { className: 'ban-hatch' }) : null,
          h(
            'div',
            { className: 'map-pillar-content map-top-row' },
            topTag,
            h('span', { className: `map-accent-dot map-dot-${m.id}` })
          ),
          h(
            'div',
            { className: 'map-pillar-content' },
            h('div', { className: 'map-title font-hud' }, m.name),
            h('div', { className: 'map-cn' }, m.cn)
          ),
          h('div', { className: 'map-pillar-content' }, bottomNode)
        );
      })
    );

    return h('div', { className: 'stack-md' }, topBar, sideBanner, pillars);
  }

  // --- PHASE 5: Official Broadcast Match Sheet ---
  function renderSummaryPhase(s) {
    const host = isHostUser();
    const announcement = buildMatchAnnouncement(s);

    const headCard = h(
      'div',
      { className: 'hud-panel hud-panel-gold summary-head-card' },
      h(
        'div',
        null,
        h('div', { className: 'font-mono text-gold' }, `OFFICIAL MATCH SHEET // ROOM #${s.roomId}`),
        h('h2', { className: 'font-hud' }, s.room.title)
      ),
      h(
        'div',
        { className: 'toolbar-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-gold hud-cut-sm font-hud',
            onClick: () => copyTextToClipboard(announcement, '已复制赛程公告')
          },
          '复制赛程公告'
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'btn font-mono',
            onClick: () => exportMatchJSON(s)
          },
          'EXPORT JSON'
        ),
        host
          ? h(
              'button',
              {
                type: 'button',
                className: 'btn btn-gold-outline font-hud',
                onClick: () =>
                  openConfirmModal({
                    title: '开启新一轮对阵',
                    message: '确定要清空当前选人与 BP 记录并返回房间大厅吗？（所有队员将在大厅重新就位）',
                    confirmLabel: '确认重置',
                    onConfirm: () => sendAction('match:reset')
                  })
              },
              'NEW MATCH'
            )
          : null
      )
    );

    const teamsGrid = h(
      'div',
      { className: 'summary-teams-grid' },
      ...['A', 'B'].map((key) => {
        const ids = key === 'A' ? s.draft.teamA : s.draft.teamB;
        const isA = key === 'A';
        return h(
          'div',
          { className: `hud-panel ${isA ? 'hud-panel-ct' : 'hud-panel-t'}` },
          h(
            'div',
            { className: 'team-col-head' },
            h('div', { className: 'team-col-title font-hud' }, getTeamName(s, key)),
            h('div', { className: 'font-mono elo-gold' }, `AVG ${calcAvgElo(s, ids)}`)
          ),
          h(
            'div',
            { className: 'slot-list' },
            ...ids.map((id, i) => {
              const p = getPlayer(s, id);
              if (!p) {
                return h('div', { className: 'slot-item slot-waiting font-mono' }, '已移除成员');
              }
              return h(
                'div',
                { className: 'slot-item' },
                h(
                  'div',
                  { className: 'player-left' },
                  renderAvatarNode(p, 'avatar-sm', i === 0 ? 'C' : null),
                  h('span', { className: 'player-name truncate' }, `${i === 0 ? '★ ' : ''}${p.name}`),
                  h('span', { className: 'player-sub font-mono' }, p.role)
                ),
                h('span', { className: 'elo-val elo-gold font-mono' }, String(p.elo))
              );
            })
          )
        );
      })
    );

    const mapsCard = h(
      'div',
      { className: 'hud-panel' },
      h(
        'div',
        { className: 'panel-bar' },
        h('span', { className: 'font-hud' }, 'BO5 SERIES MAPS'),
        h(
          'div',
          { className: 'toolbar-actions' },
          ...s.veto.bans.map((b) => {
            const m = getMap(b.mapId);
            return h(
              'span',
              { className: 'ban-pill font-mono' },
              `BAN: ${m ? m.name : b.mapId} (${getTeamName(s, b.by)})`
            );
          })
        )
      ),
      h(
        'div',
        { className: 'summary-maps-grid' },
        ...s.veto.picks.map((p) => {
          const m = getMap(p.mapId) || { id: p.mapId, name: p.mapId, cn: '' };
          const { ctTeamName, tTeamName } = resolvePickSides(p, s);
          return h(
            'div',
            { className: `summary-map-card map-bg-${m.id}` },
            h(
              'div',
              { className: 'map-pillar-content map-top-row' },
              h('span', { className: 'map-tag tag-pick font-hud' }, `MAP ${p.mapNum}`),
              h('span', { className: 'font-mono login-hint truncate' }, getTeamName(s, p.pickedBy))
            ),
            h(
              'div',
              { className: 'map-pillar-content' },
              h('div', { className: 'map-title font-hud' }, m.name),
              h('div', { className: 'map-cn' }, m.cn)
            ),
            h(
              'div',
              { className: 'map-pillar-content map-bottom font-mono' },
              h('div', { className: 'text-ct truncate' }, `CT: ${ctTeamName}`),
              h('div', { className: 'text-t truncate' }, `T: ${tTeamName}`)
            )
          );
        }),
        s.veto.decider
          ? (() => {
              const dm = getMap(s.veto.decider.mapId) || {
                id: s.veto.decider.mapId,
                name: s.veto.decider.mapId,
                cn: ''
              };
              const mode = s.veto.decider.sideMode;
              const sideTxt =
                mode === 'KNIFE'
                  ? 'KNIFE FOR SIDE'
                  : mode === 'A_CT'
                  ? `CT: ${getTeamName(s, 'A')}`
                  : `CT: ${getTeamName(s, 'B')}`;
              return h(
                'div',
                { className: `summary-map-card map-bg-${dm.id}` },
                h(
                  'div',
                  { className: 'map-pillar-content map-top-row' },
                  h('span', { className: 'map-tag tag-gold font-hud' }, 'MAP 5'),
                  h('span', { className: 'font-mono text-gold' }, 'DECIDER')
                ),
                h(
                  'div',
                  { className: 'map-pillar-content' },
                  h('div', { className: 'map-title font-hud' }, dm.name),
                  h('div', { className: 'map-cn' }, dm.cn)
                ),
                h('div', { className: 'map-pillar-content map-bottom font-mono text-gold' }, sideTxt)
              );
            })()
          : null
      )
    );

    const noticeCard = h(
      'div',
      { className: 'hud-panel draft-header-panel' },
      h('pre', { className: 'notice-pre font-mono' }, announcement)
    );

    return h('div', { className: 'stack-md' }, headCard, teamsGrid, mapsCard, noticeCard);
  }

  // =========================================================================
  // 9. Root Render Dispatcher
  // =========================================================================
  function render() {
    renderHeader();
    const root = document.getElementById('app-root');
    if (!root) return;

    if (clientState.booting) {
      mount(
        root,
        h(
          'div',
          { className: 'login-stage' },
          h('div', { className: 'hud-panel modal-box font-mono' }, '正在连接对局服务器...')
        )
      );
      return;
    }

    const s = clientState.serverState;
    if (!s) {
      mount(root, renderLoginPhase());
      return;
    }

    if (s.phase === 'lobby') mount(root, renderLobbyPhase(s));
    else if (s.phase === 'draft') mount(root, renderDraftPhase(s));
    else if (s.phase === 'veto') mount(root, renderVetoPhase(s));
    else if (s.phase === 'summary') mount(root, renderSummaryPhase(s));
    else mount(root, renderLobbyPhase(s));
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})();
