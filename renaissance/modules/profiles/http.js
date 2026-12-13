'use strict';
// Small fetch helpers shared by every platform. `deps.fetch` can be swapped in tests.

const deps = { fetch: (...a) => globalThis.fetch(...a) };

class PlatformError extends Error {
  constructor(platform, message, status, body) {
    super(`${platform}: ${message}`);
    this.platform = platform;
    this.status = status;
    this.body = body;
  }
}

async function readJson(res) {
  const text = await res.text();
  if (!text) return {};
  try { return JSON.parse(text); } catch { return { raw: text }; }
}

// Pulls a human-readable message out of the different error shapes the platforms use.
function errorMessage(body, status) {
  if (!body) return `HTTP ${status}`;
  const e = body.error;
  if (typeof e === 'string') return body.error_description ? `${e}: ${body.error_description}` : e;
  if (e && typeof e === 'object') {
    if (e.message) return e.message;
    if (e.code && e.code !== 'ok') return `${e.code}${e.log_id ? ` (log ${e.log_id})` : ''}`;
  }
  if (body.message) return body.message;
  if (body.raw) return String(body.raw).slice(0, 300);
  return `HTTP ${status}`;
}

async function call(platform, url, opts = {}) {
  const init = { method: opts.method || 'GET', headers: { ...(opts.headers || {}) } };
  if (opts.token) init.headers.Authorization = `Bearer ${opts.token}`;
  if (opts.form) {
    init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
    init.body = new URLSearchParams(opts.form).toString();
  } else if (opts.json !== undefined) {
    init.headers['Content-Type'] = 'application/json; charset=UTF-8';
    init.body = JSON.stringify(opts.json);
  } else if (opts.body !== undefined) {
    init.body = opts.body;
  }
  const res = await deps.fetch(url, init);
  if (opts.raw) return res;
  const body = await readJson(res);
  // TikTok answers 200 with error.code !== 'ok' on some failures.
  const tiktokErr = body && body.error && typeof body.error === 'object' && body.error.code && body.error.code !== 'ok';
  if (!res.ok || tiktokErr) throw new PlatformError(platform, errorMessage(body, res.status), res.status, body);
  return body;
}

module.exports = { deps, call, PlatformError, errorMessage };
