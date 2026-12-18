// Sign-in for the whole app, shared by the Cloud Function and the local backend.
// Everyone signs in with a login from logins.json (password hashes only, not in git),
// created with: node set-logins.js. A login with "role": "tracker" sees only the Work Tracker;
// every other login sees everything.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const LOGINS_FILE = path.join(__dirname, 'logins.json');
const TOKEN_DAYS = 30;
const MAX_FAILURES = 10;
const LOCK_MS = 15 * 60 * 1000;

// Reachable without signing in: the sign-in itself, the open-tracking pixel inside
// sent emails, and tracker files (their random names cannot be guessed, and
// video/image tags cannot send a sign-in header).
const PUBLIC_GET = [/^\/api\/outreach\/track-open\/[^/]+$/, /^\/api\/tracker\/files\/[^/]+$/, /^\/api\/telegram\/register$/];

const hashPassword = (password, salt) => crypto.scryptSync(String(password).slice(0, 200), salt, 32);
const sign = (user, payload) => crypto.createHmac('sha256', user.hash).update(payload).digest('base64url');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);

const registerAuth = (app, loginsFile = LOGINS_FILE) => {
  const loadUsers = () => {
    let admins = [];
    try {
      admins = JSON.parse(fs.readFileSync(loginsFile, 'utf8')).map(u => ({ ...u, role: u.role === 'tracker' ? 'tracker' : 'admin' }));
    } catch (error) {
      if (error.code !== 'ENOENT') console.error('logins file:', error.message);
    }
    return admins;
  };

  // Changing a password changes the hash, which signs that person out everywhere.
  const verify = (token) => {
    const [body, signature] = String(token || '').split('.');
    if (!body || !signature) return null;
    const payload = Buffer.from(body, 'base64url').toString();
    const [name, expires] = payload.split('|');
    const user = loadUsers().find(u => u.name === name);
    if (!user || !(Number(expires) > Date.now())) return null;
    return same(Buffer.from(signature), Buffer.from(sign(user, payload))) ? user : null;
  };

  const failures = new Map();

  app.post('/api/login', (req, res) => {
    // People sign in with their username (or an email address, if their login has one).
    const id = String(req.body?.username || '').trim().toLowerCase();
    const failed = failures.get(id);
    if (failed?.count >= MAX_FAILURES && failed.until > Date.now()) {
      return res.status(429).json({ error: 'Too many wrong attempts. Try again in 15 minutes.' });
    }
    const user = loadUsers().find(u => (u.username || u.email) === id);
    if (!user || !same(hashPassword(req.body?.password || '', user.salt), Buffer.from(user.hash, 'hex'))) {
      if (user) {
        const count = failed && failed.until > Date.now() ? failed.count + 1 : 1;
        failures.set(id, { count, until: Date.now() + LOCK_MS });
      }
      return res.status(401).json({ error: 'Wrong username or password' });
    }
    failures.delete(id);
    const payload = `${user.name}|${Date.now() + TOKEN_DAYS * 24 * 60 * 60 * 1000}`;
    res.json({ token: `${Buffer.from(payload).toString('base64url')}.${sign(user, payload)}`, name: user.name, role: user.role });
  });

  app.use((req, res, next) => {
    // Express matches routes ignoring case, so the checks must too.
    const url = req.path.toLowerCase().replace(/\/+$/, '');
    if (req.method === 'OPTIONS' || !url.startsWith('/api/') || url === '/api/login') return next();
    // Telegram cannot sign in; the handler checks its secret header instead.
    if (req.method === 'POST' && url === '/api/telegram/webhook') return next();
    if ((req.method === 'GET' || req.method === 'HEAD') && PUBLIC_GET.some(p => p.test(url))) return next();
    const user = verify((req.headers.authorization || '').replace(/^Bearer /, ''));
    if (!user) return res.status(401).json({ error: 'Please sign in' });
    if (user.role !== 'admin' && !url.startsWith('/api/tracker/')) return res.status(403).json({ error: 'Not allowed' });
    req.user = user;
    next();
  });
};

module.exports = { registerAuth, hashPassword, LOGINS_FILE };
