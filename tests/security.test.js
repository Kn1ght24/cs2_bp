const test = require('node:test');
const assert = require('node:assert/strict');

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
  clampElo,
  createRateLimiter,
  createActionThrottle,
  allowedMethodsMiddleware,
  securityHeadersMiddleware
} = require('../server/security');

test('resolveSessionSecret 在生产环境拒绝空密钥与占位符密钥', () => {
  assert.throws(
    () => resolveSessionSecret({ env: { NODE_ENV: 'production', SESSION_SECRET: '' } }),
    /SESSION_SECRET/
  );
  assert.throws(
    () => resolveSessionSecret({ env: { NODE_ENV: 'production', SESSION_SECRET: 'replace_with_a_strong_random_secret' } }),
    /SESSION_SECRET/
  );
  assert.throws(
    () => resolveSessionSecret({ env: { NODE_ENV: 'production', SESSION_SECRET: 'short123' } }),
    /SESSION_SECRET/
  );

  const valid = 'a'.repeat(32);
  assert.equal(resolveSessionSecret({ env: { NODE_ENV: 'production', SESSION_SECRET: valid } }), valid);
});

test('resolveSessionSecret 在非生产环境回退生成随机密钥并告警', () => {
  const warnings = [];
  const logger = { warn: (msg) => warnings.push(msg) };
  const s1 = resolveSessionSecret({ env: { NODE_ENV: 'development' }, logger });
  const s2 = resolveSessionSecret({ env: { NODE_ENV: 'development' }, logger });
  assert.equal(s1.length, 64);
  assert.notEqual(s1, s2);
  assert.equal(warnings.length, 2);
});

test('hashPassword 与 verifyPassword 正确校验加盐哈希密码', () => {
  const hash1 = hashPassword('CS2-Match-2026!');
  const hash2 = hashPassword('CS2-Match-2026!');
  assert.notEqual(hash1, hash2);
  assert.equal(verifyPassword('CS2-Match-2026!', hash1), true);
  assert.equal(verifyPassword('wrong-pass', hash1), false);
  assert.equal(verifyPassword('CS2-Match-2026!', 'malformed'), false);
});

test('generateCsrfToken 与 verifyCsrfToken 恒定时间比对', () => {
  const token = generateCsrfToken();
  assert.equal(token.length, 64);
  assert.equal(verifyCsrfToken(token, token), true);
  assert.equal(verifyCsrfToken(token, '0'.repeat(64)), false);
  assert.equal(verifyCsrfToken(token, ''), false);
  assert.equal(verifyCsrfToken(token, null), false);
});

test('输入清洗与白名单校验阻断畸形输入与 SVG XSS 载体', () => {
  assert.equal(sanitizeRoomId('  5epl-8848 '), '5EPL-8848');
  assert.equal(sanitizeRoomId('cs2_ok_1'), 'CS2_OK_1');
  assert.equal(sanitizeRoomId('a'), '');
  assert.equal(sanitizeRoomId('../etc/passwd'), '');
  assert.equal(sanitizeRoomId('ROOM<script>'), '');

  assert.equal(sanitizeText('  Kn1ght\u0000\n24  ', 10), 'Kn1ght24');
  assert.equal(sanitizeColor('#4EA1F3'), '#4ea1f3');
  assert.equal(sanitizeColor('red; onclick=alert(1)'), '#e6b800');

  assert.equal(sanitizeAvatarUrl(''), '');
  assert.equal(sanitizeAvatarUrl(null), '');
  const validPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
  const validJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  const validWebp = 'data:image/webp;base64,UklGRiQAAABXRUJQVlA4';
  assert.equal(sanitizeAvatarUrl(validPng), validPng);
  assert.equal(sanitizeAvatarUrl(validJpeg), validJpeg);
  assert.equal(sanitizeAvatarUrl(validWebp), validWebp);
  assert.equal(sanitizeAvatarUrl('data:image/png;base64,SGVsbG8gd29ybGQ='), null);
  assert.equal(sanitizeAvatarUrl('data:image/jpeg;base64,iVBORw0KGgoAAAANSUhEUg=='), null);
  assert.equal(sanitizeAvatarUrl('data:image/webp;base64,UklGRiQAAABBVkk='), null);
  assert.equal(sanitizeAvatarUrl('data:image/svg+xml;base64,PHN2Zz4='), null);
  assert.equal(sanitizeAvatarUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeAvatarUrl('https://evil.example/a.png'), null);
  assert.equal(sanitizeAvatarUrl('data:image/png;base64,' + 'A'.repeat(120001)), null);

  assert.equal(clampElo('99999'), 4000);
  assert.equal(clampElo('100'), 500);
  assert.equal(clampElo('abc', 2100), 2100);
});

test('createRateLimiter 与 createActionThrottle 正确拦截高频请求', () => {
  const limiter = createRateLimiter({ windowMs: 10000, max: 2 });
  let statusCode = 200;
  let nextCount = 0;
  const req = { ip: '127.0.0.1' };
  const res = {
    status(code) {
      statusCode = code;
      return { json: () => {} };
    }
  };
  const next = () => { nextCount += 1; };

  limiter.middleware(req, res, next);
  limiter.middleware(req, res, next);
  assert.equal(nextCount, 2);
  assert.equal(statusCode, 200);

  limiter.middleware(req, res, next);
  assert.equal(nextCount, 2);
  assert.equal(statusCode, 429);
  limiter.close();

  const throttle = createActionThrottle({ windowMs: 10000, max: 2 });
  assert.equal(throttle.allow('s1'), true);
  assert.equal(throttle.allow('s1'), true);
  assert.equal(throttle.allow('s1'), false);
  throttle.close();
});

test('allowedMethodsMiddleware 与 securityHeadersMiddleware 正确设置响应状态与安全头', () => {
  let statusCode = 200;
  let nextCalled = false;
  const headers = {};
  const res = {
    status(c) { statusCode = c; return { json: () => {} }; },
    setHeader(k, v) { headers[k.toLowerCase()] = v; }
  };

  allowedMethodsMiddleware({ method: 'DELETE' }, res, () => { nextCalled = true; });
  assert.equal(statusCode, 405);
  assert.equal(nextCalled, false);

  allowedMethodsMiddleware({ method: 'POST' }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);

  let secNext = false;
  securityHeadersMiddleware({ path: '/api/me' }, res, () => { secNext = true; });
  assert.equal(secNext, true);
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.equal(headers['x-frame-options'], 'DENY');
  assert.equal(headers['cache-control'], 'no-store');
  assert.match(headers['content-security-policy'], /script-src 'self'/);
  assert.match(headers['content-security-policy'], /img-src 'self' data: blob:/);
  assert.doesNotMatch(headers['content-security-policy'], /unsafe-inline/);
  assert.doesNotMatch(headers['content-security-policy'], /unsafe-eval/);
});
