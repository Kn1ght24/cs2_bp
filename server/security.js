const crypto = require('crypto');

const PLACEHOLDER_SECRETS = new Set([
  'replace_with_a_strong_random_secret',
  'replace_with_a_strong_admin_key',
  'cs2-inhouse-dev-secret',
  'changeme',
  'secret'
]);

const ROOM_ID_RE = /^[A-Z0-9_-]{2,24}$/;
const INVITE_TOKEN_RE = /^[A-Za-z0-9_-]{12,64}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const AVATAR_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const ALLOWED_HTTP_METHODS = new Set(['GET', 'HEAD', 'POST', 'OPTIONS']);

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');

/**
 * 解析会话签名密钥：生产环境强制要求强随机环境变量，开发/测试环境回退到临时随机密钥并告警。
 */
function resolveSessionSecret({ env = process.env, logger = console } = {}) {
  const raw = typeof env.SESSION_SECRET === 'string' ? env.SESSION_SECRET.trim() : '';
  const isWeak = !raw || raw.length < 16 || PLACEHOLDER_SECRETS.has(raw.toLowerCase());
  if (!isWeak) {
    return raw;
  }

  if (env.NODE_ENV === 'production') {
    throw new Error('生产环境必须配置足够强度的 SESSION_SECRET 环境变量（至少 16 位且非示例占位值）');
  }

  logger.warn('[security] 未检测到有效 SESSION_SECRET，已生成仅限当前进程使用的临时随机密钥（实例隔离，切勿用于生产横向扩展）。');
  return crypto.randomBytes(32).toString('hex');
}

/**
 * 解析管理员密钥：生产环境未配置或过弱时默认安全关闭；开发/测试环境未配置时生成高熵临时密钥。
 */
function resolveAdminKey({ env = process.env, logger = console } = {}) {
  const raw = typeof env.ADMIN_KEY === 'string' ? env.ADMIN_KEY.trim() : '';
  const isWeak = !raw || raw.length < 16 || PLACEHOLDER_SECRETS.has(raw.toLowerCase());
  if (!isWeak) {
    return raw;
  }

  if (env.NODE_ENV === 'production') {
    logger.warn('[security] 未配置有效 ADMIN_KEY，生产环境默认关闭管理员模式。');
    return null;
  }

  const generated = `cs2adm_${crypto.randomBytes(20).toString('base64url')}`;
  if (env.NODE_ENV !== 'test') {
    logger.info(`[dev] 未检测到有效 ADMIN_KEY，已生成本次开发临时管理员密钥: ${generated}`);
  }
  return generated;
}

/**
 * 使用 SHA-256 摘要 + timingSafeEqual 恒定时间比对管理员密钥，防止长度与时序侧信道泄露。
 */
function verifyAdminKey(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const trimmedProvided = provided.trim();
  const trimmedExpected = expected.trim();
  if (!trimmedProvided || !trimmedExpected) return false;

  const actualDigest = crypto.createHash('sha256').update(trimmedProvided, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(trimmedExpected, 'utf8').digest();
  return crypto.timingSafeEqual(actualDigest, expectedDigest);
}

function sanitizeInviteToken(raw) {
  const cleaned = String(raw ?? '').trim();
  return INVITE_TOKEN_RE.test(cleaned) ? cleaned : '';
}

/**
 * 使用 scrypt + 16 字节随机盐派生密码哈希，避免房间密码明文存储。
 */
function hashPassword(plain) {
  const normalized = String(plain ?? '');
  if (!normalized) {
    throw new Error('密码不能为空');
  }
  const saltHex = crypto.randomBytes(16).toString('hex');
  const derivedHex = crypto.scryptSync(normalized, saltHex, 64).toString('hex');
  return `${saltHex}:${derivedHex}`;
}

/**
 * 恒定时间比对房间密码哈希，防时序侧信道泄露。
 */
function verifyPassword(plain, stored) {
  if (typeof plain !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [saltHex, derivedHex] = parts;
  if (!saltHex || !derivedHex || derivedHex.length % 2 !== 0) return false;

  try {
    const expectedBuf = Buffer.from(derivedHex, 'hex');
    const actualBuf = crypto.scryptSync(plain, saltHex, expectedBuf.length);
    if (actualBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

function generateCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

function verifyCsrfToken(expected, provided) {
  if (typeof expected !== 'string' || typeof provided !== 'string') return false;
  if (!expected || !provided) return false;
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function sanitizeRoomId(raw) {
  const cleaned = String(raw ?? '').trim().toUpperCase();
  return ROOM_ID_RE.test(cleaned) ? cleaned : '';
}

function sanitizeText(raw, maxLen = 40) {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLen);
}

function sanitizeColor(raw, fallback = '#e6b800') {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

/**
 * 核验 Base64 头像载荷前 12 字节文件头魔数，确保声明 MIME 与真实图像格式一致。
 */
function hasValidImageMagicBytes(mimeSubtype, base64Payload) {
  if (typeof base64Payload !== 'string' || !base64Payload) return false;
  const head = base64Payload.slice(0, Math.min(base64Payload.length, 16));
  let buf;
  try {
    buf = Buffer.from(head, 'base64');
  } catch {
    return false;
  }

  if (mimeSubtype === 'png') {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeSubtype === 'jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeSubtype === 'webp') {
    return (
      buf.length >= 12 &&
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
    );
  }
  return false;
}

/**
 * 严格允许 png/jpeg/webp Base64 Data URL，阻断 SVG/脚本载荷、伪造魔数与超长图片；空值返回 ''，非法返回 null。
 */
function sanitizeAvatarUrl(raw) {
  if (raw === undefined || raw === null || raw === '') return '';
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > 120000) return null;

  const match = AVATAR_DATA_URL_RE.exec(trimmed);
  if (!match) return null;

  const commaIdx = trimmed.indexOf(',');
  const payload = commaIdx >= 0 ? trimmed.slice(commaIdx + 1) : '';
  return hasValidImageMagicBytes(match[1], payload) ? trimmed : null;
}

function clampElo(raw, fallback = 2000) {
  const parsed = Number.parseInt(String(raw ?? ''), 10);
  const base = Number.isNaN(parsed) ? fallback : parsed;
  return Math.max(500, Math.min(4000, base));
}

function createRateLimiter({ windowMs = 60000, max = 60, message = '请求过于频繁，请稍后再试' } = {}) {
  const hits = new Map();

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (entry.resetAt <= now) {
        hits.delete(key);
      }
    }
  }, Math.max(1000, windowMs));
  if (typeof timer.unref === 'function') timer.unref();

  function middleware(req, res, next) {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    let entry = hits.get(ip);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(ip, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      return res.status(429).json({ ok: false, message });
    }
    return next();
  }

  return {
    middleware,
    reset() {
      hits.clear();
    },
    close() {
      clearInterval(timer);
      hits.clear();
    }
  };
}

function createActionThrottle({ windowMs = 10000, max = 40 } = {}) {
  const buckets = new Map();

  function allow(key) {
    const now = Date.now();
    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }
    entry.count += 1;
    return entry.count <= max;
  }

  return {
    allow,
    delete(key) {
      buckets.delete(key);
    },
    close() {
      buckets.clear();
    }
  };
}

function allowedMethodsMiddleware(req, res, next) {
  if (!ALLOWED_HTTP_METHODS.has(req.method)) {
    return res.status(405).json({ ok: false, message: 'Method Not Allowed' });
  }
  return next();
}

function securityHeadersMiddleware(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', CSP_HEADER);
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  return next();
}

module.exports = {
  PLACEHOLDER_SECRETS,
  CSP_HEADER,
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
  clampElo,
  createRateLimiter,
  createActionThrottle,
  allowedMethodsMiddleware,
  securityHeadersMiddleware
};
