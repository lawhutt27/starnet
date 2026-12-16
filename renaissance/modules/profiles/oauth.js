'use strict';
// Official OAuth 2.0 "installed app" sign-in: PKCE + a one-shot listener on 127.0.0.1.
// Your password is typed only on the platform's own page in your browser; the app
// receives a revocable token, never your password.

const crypto = require('crypto');
const http = require('http');
const { execFile } = require('child_process');

function makeVerifier() {
  return crypto.randomBytes(48).toString('base64url'); // 64 chars, unreserved set
}

// Google uses base64url(SHA256); TikTok desktop wants hex(SHA256).
function makeChallenge(verifier, encoding = 'base64url') {
  return crypto.createHash('sha256').update(verifier).digest(encoding === 'hex' ? 'hex' : 'base64url');
}

function makeState() {
  return crypto.randomBytes(16).toString('hex');
}

const DONE_PAGE = (ok, msg) => `<!doctype html><meta charset="utf-8"><title>2nd Renaissance</title>
<body style="font:16px system-ui;background:#14110d;color:#efe6d6;display:grid;place-items:center;height:100vh;margin:0">
<div style="text-align:center;max-width:420px"><h1 style="font-weight:600">${ok ? 'Connected' : 'Sign-in did not finish'}</h1>
<p>${msg}</p></div></body>`;

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Starts a listener on 127.0.0.1 (random port unless one is given) and resolves with the
 * query of the first request to `path`. Closes itself after one hit or on timeout.
 */
function listenForCallback({ path = '/callback/', port = 0, timeoutMs = 5 * 60 * 1000 } = {}) {
  return new Promise((resolveListen, rejectListen) => {
    let settle;
    const result = new Promise((resolve, reject) => { settle = { resolve, reject }; });
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      const norm = (p) => p.replace(/\/+$/, '');
      if (norm(url.pathname) !== norm(path)) { res.writeHead(404); res.end(); return; }
      const q = Object.fromEntries(url.searchParams);
      const ok = !!q.code && !q.error;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(DONE_PAGE(ok, ok ? 'You can close this tab and go back to 2nd Renaissance.'
        : escapeHtml(q.error_description || q.error || 'No code was returned.')));
      clearTimeout(timer);
      server.close();
      settle.resolve(q);
    });
    const timer = setTimeout(() => { server.close(); settle.reject(new Error('Sign-in timed out after 5 minutes. Click Connect to try again.')); }, timeoutMs);
    timer.unref?.();
    server.on('error', (err) => { clearTimeout(timer); rejectListen(err); });
    server.listen(port, '127.0.0.1', () => {
      resolveListen({ port: server.address().port, result, close: () => { clearTimeout(timer); server.close(); } });
    });
  });
}

// Opens the system browser without a shell, so characters like & in the URL are safe.
function openBrowser(url) {
  if (!/^https:\/\//.test(url)) return;
  const p = process.platform;
  const [cmd, args] = p === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : p === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { execFile(cmd, args, { windowsHide: true }, () => {}); } catch { /* the panel shows the link too */ }
}

module.exports = { makeVerifier, makeChallenge, makeState, listenForCallback, openBrowser };
