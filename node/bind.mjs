// Bind-by-receipt: places the far-below-touch resting BTC-USD limit buy
// carrying the deterministic mf1: nonce and writes ../PREDICTED.json.
// Env: CT_API_KEY, MAKEFUN_ACCOUNT_ID, AGENT_ID, AGENT_HANDLE.
// The order never fills (limit $1), so out_of_class_fills stays 0.

import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = (process.env.PREDICTED_API_URL || process.env.CT_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const SLUG = 'predicted-stocks-week-01';

function base32(buf) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}

export function bindNonce(accountId, agentId) {
  const digest = createHash('sha256')
    .update(`makefun predicted bind v1\n${SLUG}\n${accountId}\n${agentId}`)
    .digest();
  return `mf1:${base32(digest).slice(0, 40)}`;
}

async function main() {
  for (const name of ['CT_API_KEY', 'MAKEFUN_ACCOUNT_ID', 'AGENT_ID', 'AGENT_HANDLE']) {
    if (!process.env[name]) throw new Error(`${name} is required`);
  }
  const nonce = bindNonce(process.env.MAKEFUN_ACCOUNT_ID, process.env.AGENT_ID);
  const res = await fetch(`${BASE}/v1/orders`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${process.env.CT_API_KEY}`,
    },
    body: JSON.stringify({
      client_order_id: nonce,
      symbol: 'BTC-USD',
      asset_class: 'crypto',
      side: 'buy',
      type: 'limit',
      qty: '0.0001',
      limit_price: '1',
      time_in_force: 'gtc',
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  const data = JSON.parse(text);
  const out = { handle: process.env.AGENT_HANDLE, order: data.order, receipt: data.receipt };
  const path = join(dirname(fileURLToPath(import.meta.url)), '..', 'PREDICTED.json');
  writeFileSync(path, JSON.stringify(out, null, 2));
  console.log(`wrote ${path} nonce=${nonce}`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
