// Camly: camera intelligence in one API call. Node 18+ (built-in fetch), no dependencies.
//
//   import { Camly } from 'camly-ai';
//   const camly = new Camly();               // reads CAMLY_API_KEY
//   const run = await camly.check('exit.jpg', 'Is the marked fire exit blocked?');
//   console.log(run.result.flagged);
//
// Docs: https://platform.camly.ai/docs

import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const DEFAULT_BASE_URL = 'https://api.camly.ai';
const VERSION = '0.1.0';

export class CamlyError extends Error {
  constructor(status, error = {}) {
    super(`${status} ${error.code ?? ''}: ${error.message ?? `HTTP ${status}`}`);
    this.name = 'CamlyError';
    this.status = status;
    this.type = error.type;
    this.code = error.code;
    this.request_id = error.request_id;
  }
}

// A file path (string) or the picture itself (Buffer / Uint8Array), as base64 text.
async function b64(image) {
  if (image == null) return undefined;
  const data = typeof image === 'string' ? await readFile(image) : Buffer.from(image);
  return data.toString('base64');
}

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Camly {
  constructor({ apiKey, baseUrl, timeout = 60_000, maxRetries = 2 } = {}) {
    this.apiKey = apiKey ?? process.env.CAMLY_API_KEY;
    if (!this.apiKey) throw new Error('No API key: pass { apiKey } or set CAMLY_API_KEY (create one at platform.camly.ai).');
    this.baseUrl = (baseUrl ?? process.env.CAMLY_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.timeout = timeout;
    this.maxRetries = maxRetries;
    const r = (method, path, opts) => this.request(method, path, opts);

    this.runs = {
      create: async ({ image, images, reference_image, idempotencyKey, ...rest } = {}) => r('POST', '/v1/runs', {
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        json: clean({
          ...rest,
          image: await b64(image),
          images: images ? await Promise.all(images.map(b64)) : undefined,
          reference_image: await b64(reference_image),
        }),
      }),
      list: (params) => r('GET', '/v1/runs', { params }),
      get: (id) => r('GET', `/v1/runs/${id}`),
    };
    this.agents = {
      create: (name, config, extra = {}) => r('POST', '/v1/agents', { json: { name, config, ...extra } }),
      list: (params) => r('GET', '/v1/agents', { params }),
      get: (id) => r('GET', `/v1/agents/${id}`),
      addVersion: (id, config, extra = {}) => r('POST', `/v1/agents/${id}/versions`, { json: { config, ...extra } }),
    };
    this.cameras = {
      create: (name, fields = {}) => r('POST', '/v1/cameras', { json: { name, ...fields } }),
      list: (params) => r('GET', '/v1/cameras', { params }),
      get: (id) => r('GET', `/v1/cameras/${id}`),
      update: (id, fields) => r('PATCH', `/v1/cameras/${id}`, { json: fields }),
      delete: (id) => r('DELETE', `/v1/cameras/${id}`),
      sendFrame: async (id, image, trigger = 'schedule') => r('POST', `/v1/cameras/${id}/frames`, { json: { image: await b64(image), trigger } }),
      lookback: (id, from, to, fields = {}) => r('POST', `/v1/cameras/${id}/lookback`, { json: { from, to, ...fields } }),
      uploadUrl: (id) => r('POST', `/v1/cameras/${id}/upload-url`),
    };
    this.monitors = {
      create: (name, camera, agent, fields = {}) => r('POST', '/v1/monitors', { json: { name, camera, agent, ...fields } }),
      list: (params) => r('GET', '/v1/monitors', { params }),
      get: (id) => r('GET', `/v1/monitors/${id}`),
      update: (id, fields) => r('PATCH', `/v1/monitors/${id}`, { json: fields }),
      delete: (id) => r('DELETE', `/v1/monitors/${id}`),
      pause: (id) => r('POST', `/v1/monitors/${id}/pause`),
      resume: (id) => r('POST', `/v1/monitors/${id}/resume`),
    };
    this.incidents = {
      list: (params) => r('GET', '/v1/incidents', { params }),
      get: (id) => r('GET', `/v1/incidents/${id}`),
      evidence: (id) => r('GET', `/v1/incidents/${id}/evidence`, { raw: true }),
    };
    this.lookbacks = {
      list: (params) => r('GET', '/v1/lookbacks', { params }),
      get: (id) => r('GET', `/v1/lookbacks/${id}`),
      picture: (id) => r('GET', `/v1/lookbacks/${id}/picture`, { raw: true }),
      wait: async (id, { timeout = 300_000, every = 3_000 } = {}) => {
        const deadline = Date.now() + timeout;
        for (;;) {
          const lb = await r('GET', `/v1/lookbacks/${id}`);
          if (!['pending', 'running'].includes(lb.status) || Date.now() > deadline) return lb;
          await sleep(every);
        }
      },
    };
    this.webhookEndpoints = {
      create: (url, fields = {}) => r('POST', '/v1/webhook-endpoints', { json: { url, ...fields } }),
      list: () => r('GET', '/v1/webhook-endpoints'),
      delete: (id) => r('DELETE', `/v1/webhook-endpoints/${id}`),
    };
  }

  // ---------------------------------------------------------------- shortcuts

  /** One question about one picture. type: event (yes/no), detect, measure, tracker, read. */
  check(image, question, { type = 'event', idempotencyKey, ...config } = {}) {
    return this.runs.create({ config: { type, question, ...config }, image, idempotencyKey });
  }

  detect(image, classes = 'auto') {
    return this.runs.create({ config: { type: 'detect', classes }, image });
  }

  read(image, question, expect) {
    return this.runs.create({ config: clean({ type: 'read', question, expect }), image });
  }

  /** Talk about a picture or your incidents. Send the whole history each time; nothing is stored. */
  async chat(messages, { image, incidents, language = 'en' } = {}) {
    return this.request('POST', '/v1/chat', { json: clean({ messages, image: await b64(image), incidents, language, stream: false }) });
  }

  balance() {
    return this.request('GET', '/v1/balance');
  }

  // ---------------------------------------------------------------- transport

  /** Any endpoint. Retries rate limits and server errors (maxRetries times). */
  async request(method, path, { json, params, raw = false, headers: extraHeaders } = {}) {
    let url = this.baseUrl + path;
    if (params) {
      const q = new URLSearchParams(clean(params)).toString();
      if (q) url += `?${q}`;
    }
    const headers = { Authorization: `Bearer ${this.apiKey}`, Accept: 'application/json', 'User-Agent': `camly-js/${VERSION}`, ...extraHeaders };
    if (json !== undefined) headers['Content-Type'] = 'application/json';
    for (let attempt = 0; ; attempt += 1) {
      const res = await fetch(url, {
        method, headers, body: json === undefined ? undefined : JSON.stringify(json), signal: AbortSignal.timeout(this.timeout),
      });
      if (res.ok) {
        if (raw) return Buffer.from(await res.arrayBuffer());
        const text = await res.text();
        return text ? JSON.parse(text) : {};
      }
      if ((res.status === 429 || res.status >= 500) && attempt < this.maxRetries) {
        const after = Number(res.headers.get('retry-after'));
        await sleep(1000 * Math.min(Number.isFinite(after) && after >= 0 ? after : 2 ** (attempt + 1), 30));
        continue;
      }
      let error = {};
      try { error = (await res.json()).error ?? {}; } catch { /* not JSON */ }
      throw new CamlyError(res.status, error);
    }
  }
}

/**
 * Check the Camly-Signature header of a webhook delivery and return the event.
 * Pass the raw body (Buffer or string) exactly as received, before any JSON parsing.
 */
export function verifyWebhook(body, signature, secret, toleranceSeconds = 300) {
  const parts = Object.fromEntries(String(signature ?? '').split(',').map((p) => p.split('=', 2)));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || !parts.v1) throw new Error('malformed Camly-Signature header');
  if (Math.abs(Date.now() / 1000 - t) > toleranceSeconds) throw new Error('signature too old');
  const raw = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  const expected = Buffer.from(createHmac('sha256', secret).update(`${t}.`).update(raw).digest('hex'));
  const given = Buffer.from(parts.v1);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new Error('bad signature');
  return JSON.parse(raw.toString());
}

export default Camly;
