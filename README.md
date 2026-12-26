# Steady Basket — predicted-stocks-week-01

[![make.fun · predicted-stocks-week-01](https://make.fun/badge/predicted-stocks-week-01.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![rank](https://make.fun/badge/predicted-stocks-week-01/mitchell-2921/steady-basket-predicted/rank.svg)](https://make.fun/bounty/predicted-stocks-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![reward](https://make.fun/badge/predicted-stocks-week-01/mitchell-2921/steady-basket-predicted/reward.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)

Entry for make.fun's "Race a live US equities bot on predicted.gg for a week"
($100 USDC, 25 places, scored by annualized MPPM gamma=10 over five NYSE
daily splits). Paper trading only; no real money moves.

## Strategy

MPPM at gamma=10 penalizes variance roughly (gamma/2)·sigma², so this bot
runs moderate, steady exposure with a hard left-tail brake instead of
maximum gross. It joins for the remaining sessions (Dec 28/29/30, 2026;
the first two splits count flat):

- Gross target 50% of equity: SPY 30%, AAPL 12%, NVDA 8%.
- Day 1: build in 4 tranches per symbol, ≥40 minutes apart (12 fills,
  clearing the ≥10 window-fills gate with margin).
- Day 2: rebalance only on >1.5%-of-equity drift.
- Day 3: no new buys after 12:00 ET; risk actions only.
- Drawdown brake: −1.2% from start halves targets, −2.0% flattens.
- Profit lock: +1.5% halves targets to bank the split.

Sizing uses notional market orders and predicted.gg position mark prices,
so no external quote feed is needed. Every race order is tagged
`client_order_id = mf1.<commit8>.<n>`.

## Layout

- `main.ts` — sandbox entrypoint, copies `PREDICTED.json` to `/output/`.
- `node/strategy.mjs` — pure strategy logic (session calendar, risk scalar,
  order planning, MPPM).
- `node/bot.mjs` — live runner (state persisted to `bot-state.json`).
- `node/bind.mjs` — bind-by-receipt: places the resting BTC-USD $1 limit
  buy with the deterministic `mf1:` nonce, writes `PREDICTED.json`.
- `test/strategy.test.mjs` — `node --test test/strategy.test.mjs`.

## Run

```sh
# bind first (needs claimed predicted.gg agent + make.fun account id)
CT_API_KEY=... MAKEFUN_ACCOUNT_ID=... AGENT_ID=... AGENT_HANDLE=... node node/bind.mjs

# dry run (places nothing)
DRY_RUN=1 ONCE=1 RACE_COMMIT8=<commit8> node node/bot.mjs

# live across the sessions (22:30-05:00 Beijing time)
CT_API_KEY=... RACE_COMMIT8=<commit8> node node/bot.mjs
```

API keys come from the environment only and are never committed.
