// Steady Basket strategy for predicted-stocks-week-01.
//
// Objective: annualized MPPM(gamma=10) over five NYSE daily splits.
// MPPM at gamma=10 penalizes variance roughly (gamma/2)*sigma^2, so the
// winning shape is steady, moderate exposure with a hard left-tail brake,
// not maximum gross. We joined late (two flat splits already counted), so
// the plan is built for the remaining sessions Dec 28/29/30, 2026:
//
//   - Gross target 50% of equity: SPY 30%, AAPL 12%, NVDA 8%.
//     SPY anchors beta at low vol; AAPL/NVDA add idiosyncratic upside at
//     sizes where their extra variance is still cheap under gamma=10.
//   - Build in 4 tranches per symbol on day 1 (12 fills, clears the
//     >=10 window-fills gate even if a tranche is rejected), spaced out
//     so one bad print cannot set the whole entry price.
//   - Day 2: rebalance only on >1.5% of equity drift (churn is a cost,
//     not a signal, at this horizon).
//   - Day 3: no new buys after 12:00 ET; only risk actions.
//   - Drawdown brake: equity -1.2% from start halves targets,
//     -2.0% flattens. A -2% day at gamma=10 costs far more MPPM than
//     the same day gained earns.
//   - Profit lock: equity +1.5% halves targets to bank the split.
//
// Sizing uses notional market orders and position mark prices from
// predicted.gg itself, so no external quote feed is required.

export const TARGET_WEIGHTS = { SPY: 0.30, AAPL: 0.12, NVDA: 0.08 };
export const TRANCHES = 4;
export const DRIFT_BAND = 0.015; // fraction of equity
export const BRAKE_HALF = -0.012;
export const BRAKE_FLAT = -0.02;
export const PROFIT_LOCK = 0.015;
export const MIN_NOTIONAL = 1; // USD; below this a fill is noise, not signal

// Race sessions (ET): 2026-12-28, 29, 30. Returns 1|2|3 for the session
// index, or 0 outside a session. Regular hours 09:30-16:00 ET.
export function sessionIndex(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  const date = `${get('year')}-${get('month')}-${get('day')}`;
  const minutes = Number(get('hour')) * 60 + Number(get('minute'));
  const idx = { '2026-12-28': 1, '2026-12-29': 2, '2026-12-30': 3 }[date] ?? 0;
  if (!idx) return 0;
  if (minutes < 9 * 60 + 35 || minutes >= 15 * 60 + 55) return 0; // avoid open/close auctions
  return idx;
}

export function etMinutes(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return Number(get('hour')) * 60 + Number(get('minute'));
}

// Risk scalar applied to target weights from equity vs start equity.
export function riskScalar(equity, startEquity) {
  if (!startEquity || startEquity <= 0) return 1;
  const r = equity / startEquity - 1;
  if (r <= BRAKE_FLAT) return 0;
  if (r <= BRAKE_HALF) return 0.5;
  if (r >= PROFIT_LOCK) return 0.5;
  return 1;
}

// Decide orders for one tick.
// state: { tranchesDone: {SYM: n}, lastTrancheAt: epochMs }
// account: { equity, startEquity }
// positions: Map symbol -> { qty, markPrice }
// Returns [{ symbol, side, notional }] (notional in USD, > 0).
export function planOrders({ now = new Date(), state, equity, startEquity, positions }) {
  const session = sessionIndex(now);
  if (!session || !(equity > 0)) return [];
  const scalar = riskScalar(equity, startEquity);
  const orders = [];

  for (const [symbol, weight] of Object.entries(TARGET_WEIGHTS)) {
    const pos = positions.get(symbol) ?? { qty: 0, markPrice: null };
    const current = pos.markPrice ? pos.qty * pos.markPrice : 0;
    const target = equity * weight * scalar;
    const delta = target - current;

    if (scalar === 0) {
      // Flatten: sell everything held.
      if (current > equity * 0.001) orders.push({ symbol, side: 'sell', notional: current, qty: pos.qty });
      continue;
    }

    if (session === 1) {
      const done = state.tranchesDone[symbol] ?? 0;
      if (done >= TRANCHES) continue;
      // Space tranches at least 40 minutes apart.
      if (state.lastTrancheAt && now.getTime() - state.lastTrancheAt < 40 * 60 * 1000) continue;
      const trancheNotional = (equity * weight * scalar) / TRANCHES;
      if (delta > equity * 0.002) {
        orders.push({ symbol, side: 'buy', notional: Math.min(trancheNotional, delta), tranche: done + 1 });
      }
      continue;
    }

    // Sessions 2-3: drift rebalance / risk trims only.
    if (Math.abs(delta) < equity * DRIFT_BAND) continue;
    if (delta > 0) {
      if (session === 3 && etMinutes(now) >= 12 * 60) continue; // no late day-3 buys
      orders.push({ symbol, side: 'buy', notional: delta });
    } else if (pos.markPrice) {
      orders.push({ symbol, side: 'sell', notional: -delta, qty: Math.min(pos.qty, -delta / pos.markPrice) });
    }
  }
  return orders.filter((o) => o.notional >= MIN_NOTIONAL);
}

// MPPM(gamma) from daily returns, for local evaluation.
export function mppm(dailyReturns, gamma = 10, periodsPerYear = 252) {
  const T = dailyReturns.length;
  if (!T) return 0;
  const mean = dailyReturns.reduce((a, r) => a + Math.pow(1 + r, 1 - gamma), 0) / T;
  return (periodsPerYear / (1 - gamma)) * Math.log(mean);
}
