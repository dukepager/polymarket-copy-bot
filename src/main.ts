/**
 * Polymarket Copy Bot
 *
 * Finds profitable traders on Polymarket and copies their bets.
 *
 * Usage:
 *   bun run dev         — run with hot reload
 *   bun run start       — run built version
 *
 * Set DRY_RUN=false in .env to place real orders.
 */

import { config, log } from "./config.js";
import { discoverTraders } from "./leaderboard.js";
import { runMonitorLoop } from "./monitor.js";
import { tg, tgEnabled } from "./telegram.js";
import type { TrackedTrader } from "./types.js";

// Refresh the trader list every 6 hours
const TRADER_REFRESH_MS = 6 * 60 * 60 * 1000;

async function main() {
  log("info", "=== Polymarket Copy Bot starting ===");
  log("info", `Config: copyFraction=${config.copyFraction} maxTrade=$${config.maxTradeUsd} dryRun=${config.dryRun}`);
  log("info", `Filter: minPnL=$${config.minTraderProfit} minWinRate=${(config.minWinRate * 100).toFixed(0)}% minTrades=${config.minTradeCount}`);
  if (tgEnabled()) log("info", "Telegram notifications enabled");

  if (!config.polymarketPrivateKey && !config.dryRun) {
    log("error", "POLYMARKET_PRIVATE_KEY is required when DRY_RUN=false");
    process.exit(1);
  }

  // Discover initial set of traders
  const entries = await discoverTraders();

  if (entries.length === 0) {
    log("warn", "No qualifying traders found. Consider lowering MIN_TRADER_PROFIT or MIN_WIN_RATE.");
    log("warn", "Exiting.");
    process.exit(0);
  }

  const trackedTraders: TrackedTrader[] = entries.map(entry => ({
    entry,
    lastSeenTradeId: null,
    lastPollAt: 0,
    copiedTrades: new Set(),
  }));

  const traderList = entries.map(e => `• ${e.name || e.address.slice(0, 8)} — $${e.pnl.toFixed(0)} P&L`).join("\n");
  await tg(`🤖 *Copy Bot started* ${config.dryRun ? "(DRY RUN)" : ""}\n\nTracking *${entries.length}* traders:\n${traderList}\n\nCopy: ${(config.copyFraction * 100).toFixed(0)}% per trade, max $${config.maxTradeUsd}`);

  // Schedule periodic trader list refresh (runs in background)
  setInterval(async () => {
    log("info", "Refreshing trader list...");
    try {
      const freshEntries = await discoverTraders();
      const currentAddresses = new Set(trackedTraders.map(t => t.entry.address));

      // Add new traders
      for (const e of freshEntries) {
        if (!currentAddresses.has(e.address)) {
          trackedTraders.push({
            entry: e,
            lastSeenTradeId: null,
            lastPollAt: 0,
            copiedTrades: new Set(),
          });
          log("info", `Added new trader: ${e.name || e.address.slice(0, 8)}`);
        } else {
          // Update stats for existing traders
          const existing = trackedTraders.find(t => t.entry.address === e.address);
          if (existing) existing.entry = e;
        }
      }

      // Remove traders that fell off the leaderboard
      const freshAddresses = new Set(freshEntries.map(e => e.address));
      for (let i = trackedTraders.length - 1; i >= 0; i--) {
        if (!freshAddresses.has(trackedTraders[i].entry.address)) {
          log("info", `Removing trader: ${trackedTraders[i].entry.name || trackedTraders[i].entry.address.slice(0, 8)}`);
          trackedTraders.splice(i, 1);
        }
      }
    } catch (err) {
      log("warn", `Trader refresh failed: ${err}`);
    }
  }, TRADER_REFRESH_MS);

  // Handle graceful shutdown
  process.on("SIGINT", async () => {
    log("info", "Shutting down...");
    await tg("🛑 Copy Bot stopped.");
    process.exit(0);
  });
  process.on("SIGTERM", async () => {
    log("info", "Shutting down...");
    await tg("🛑 Copy Bot stopped.");
    process.exit(0);
  });

  // Run the main monitoring loop (blocks forever)
  await runMonitorLoop(trackedTraders);
}

main().catch(err => {
  console.error("Fatal error:", err);
  process.exit(1);
});
