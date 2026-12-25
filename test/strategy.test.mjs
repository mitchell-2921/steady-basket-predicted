import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planOrders, riskScalar, mppm, sessionIndex } from '../node/strategy.mjs';
import { bindNonce } from '../node/bind.mjs';

// 2026-12-28 10:00 ET = 15:00 UTC (EST, UTC-5)
const DAY1 = new Date('2026-12-28T15:00:00Z');
const DAY2 = new Date('2026-12-29T15:00:00Z');
const DAY3_LATE = new Date('2026-12-30T18:00:00Z'); // 13:00 ET
const empty = () => ({ tranchesDone: {}, lastTrancheAt: 0 });

test('session index', () => {
  assert.equal(sessionIndex(DAY1), 1);
  assert.equal(sessionIndex(DAY2), 2);
  assert.equal(sessionIndex(new Date('2026-12-25T15:00:00Z')), 0); // Christmas, closed
  assert.equal(sessionIndex(new Date('2026-12-28T14:00:00Z')), 0); // pre-open
});

test('day1 first tranche buys all three symbols at 1/4 target', () => {
  const orders = planOrders({ now: DAY1, state: empty(), equity: 100000, startEquity: 100000, positions: new Map() });
  assert.equal(orders.length, 3);
  const spy = orders.find((o) => o.symbol === 'SPY');
  assert.equal(spy.side, 'buy');
  assert.ok(Math.abs(spy.notional - 7500) < 0.01);
});

test('tranches respect 40-minute spacing', () => {
  const state = { tranchesDone: { SPY: 1, AAPL: 1, NVDA: 1 }, lastTrancheAt: DAY1.getTime() - 10 * 60 * 1000 };
  const orders = planOrders({ now: DAY1, state, equity: 100000, startEquity: 100000, positions: new Map() });
  assert.equal(orders.length, 0);
});

test('risk scalar brakes and profit lock', () => {
  assert.equal(riskScalar(100000, 100000), 1);
  assert.equal(riskScalar(98700, 100000), 0.5);
  assert.equal(riskScalar(97900, 100000), 0);
  assert.equal(riskScalar(101600, 100000), 0.5);
});

test('flatten sells all holdings', () => {
  const positions = new Map([['SPY', { qty: 40, markPrice: 600 }]]);
  const orders = planOrders({ now: DAY2, state: empty(), equity: 97900, startEquity: 100000, positions });
  assert.equal(orders.length, 1);
  assert.equal(orders[0].side, 'sell');
  assert.equal(orders[0].qty, 40);
});

test('no late day-3 buys', () => {
  const orders = planOrders({ now: DAY3_LATE, state: empty(), equity: 100000, startEquity: 100000, positions: new Map() });
  assert.equal(orders.length, 0);
});

test('mppm: cash is 0, steady gains beat volatile gains', () => {
  assert.ok(Math.abs(mppm([0, 0, 0, 0, 0])) < 1e-9);
  const steady = mppm([0, 0, 0.002, 0.002, 0.002]);
  const volatile = mppm([0, 0, 0.02, -0.015, 0.001]);
  assert.ok(steady > 0);
  assert.ok(steady > volatile);
});

test('bind nonce format', () => {
  assert.match(bindNonce('acct123', 'agt_xyz'), /^mf1:[a-z2-7]{40}$/);
});
