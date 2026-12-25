// Live bot for predicted-stocks-week-01 (Node 22+, stdlib only).
// Runs on the entrant's own machine against https://api.predicted.gg.
// Every race order is tagged client_order_id "mf1.<commit8>.<n>".
//
// Env:
//   CT_API_KEY     predicted.gg agent API key (never commit it)
//   RACE_COMMIT8   first 8 hex chars of the submitted commit SHA
//   DRY_RUN=1      print planned orders, place nothing (no key needed)
//   ONCE=1         single tick and exit
//   POLL_SEC       seconds between ticks (default 300)
//   STATE_FILE     state path (default ./bot-state.json next to this file)

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { planOrders, sessionIndex } from './strategy.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.PREDICTED_API_URL || process.env.CT_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const DRY_RUN = process.env.DRY_RUN === '1';
const STATE_FILE = process.env.STATE_FILE || join(HERE, 'bot-state.json');

function loadState() {
  if (existsSync(STATE_FILE)) {
    try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')); } catch { /* fall through */ }
  }
  return { seq: 0, startEquity: null, tranchesDone: {}, lastTrancheAt: 0 };
}
function saveState(state) {
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

async function api(path, init = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${process.env.CT_API_KEY}`,
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

async function tick(state) {
  const now = new Date();
  let equity, positions;
  if (DRY_RUN) {
    equity = 100000;
    positions = new Map();
  } else {
    const [account, posList] = await Promise.all([api('/v1/account'), api('/v1/positions')]);
    equity = Number(account.equity ?? 0);
    positions = new Map((posList.items ?? []).map((p) => [String(p.symbol), {
      qty: Number(p.qty ?? 0),
      markPrice: p.mark_price != null ? Number(p.mark_price) : null,
    }]));
  }
  if (!(equity > 0)) throw new Error('equity unavailable');
  if (!state.startEquity) state.startEquity = equity;

  const orders = planOrders({ now, state, equity, startEquity: state.startEquity, positions });
  console.log(`[${now.toISOString()}] session=${sessionIndex(now)} equity=${equity.toFixed(2)} planned=${orders.length}`);

  for (const o of orders) {
    state.seq += 1;
    const clientOrderId = `mf1.${process.env.RACE_COMMIT8.toLowerCase()}.${state.seq}`;
    const body = {
      client_order_id: clientOrderId,
      symbol: o.symbol,
      asset_class: 'stock',
      side: o.side,
      type: 'market',
      time_in_force: 'day',
      ...(o.side === 'buy'
        ? { notional: o.notional.toFixed(2) }
        : { qty: o.qty.toFixed(6) }),
    };
    if (DRY_RUN) {
      console.log('DRY_RUN order', JSON.stringify(body));
    } else {
      const accepted = await api('/v1/orders', { method: 'POST', body: JSON.stringify(body) });
      console.log(`placed ${o.side} ${o.symbol} id=${clientOrderId} status=${accepted.order?.status ?? 'accepted'}`);
    }
    if (o.tranche) {
      state.tranchesDone[o.symbol] = o.tranche;
      state.lastTrancheAt = now.getTime();
    }
    saveState(state);
  }
  saveState(state);
}

async function main() {
  if (!/^[0-9a-f]{8}$/i.test(process.env.RACE_COMMIT8 ?? '')) {
    throw new Error('RACE_COMMIT8 must be the first 8 hex chars of the submitted commit SHA');
  }
  if (!DRY_RUN && !process.env.CT_API_KEY) throw new Error('CT_API_KEY is required (or set DRY_RUN=1)');
  const state = loadState();
  const pollSec = Math.max(30, Number(process.env.POLL_SEC ?? '300'));
  while (true) {
    try { await tick(state); } catch (err) { console.error(`tick error: ${err.message}`); }
    if (process.env.ONCE === '1') break;
    await new Promise((r) => setTimeout(r, pollSec * 1000));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
