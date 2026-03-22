/**
 * Polls tracked traders for new trades and triggers copy execution.
 */

import { config, log } from "./config.js";
import { fetchTraderTrades } from "./api.js";
import { executeCopy } from "./executor.js";
import { tg } from "./telegram.js";
import type { TrackedTrader, TraderTrade } from "./types.js";

const stats = {
  polls: 0,
  newTrades: 0,
  placed: 0,
  skipped: 0,
  errors: 0,
  dryRuns: 0,
};

async function pollTrader(trader: TrackedTrader): Promise<void> {
  const label = trader.entry.name || trader.entry.address.slice(0, 8) + "...";
  const trades = await fetchTraderTrades(trader.entry.address, 10);

  if (trades.length === 0) return;

  // Sort newest first
  trades.sort((a, b) => b.timestamp - a.timestamp);

  // On first poll, just seed — don't copy historical trades
  if (trader.lastSeenTradeId === null) {
    trader.lastSeenTradeId = trades[0].id;
    log("debug", `Seeded ${label}: last trade = ${trades[0].id.slice(0, 12)}`);
    return;
  }

  // Find trades newer than the last seen
  const newTrades: TraderTrade[] = [];
  for (const t of trades) {
    if (t.id === trader.lastSeenTradeId) break;
    if (trader.copiedTrades.has(t.id)) continue;
    newTrades.push(t);
  }

  if (newTrades.length === 0) return;

  log("info", `${label} has ${newTrades.length} new trade(s)`);
  trader.lastSeenTradeId = trades[0].id;
  stats.newTrades += newTrades.length;

  // Process from oldest to newest
  for (const trade of newTrades.reverse()) {
    const result = await executeCopy(trade);
    trader.copiedTrades.add(trade.id);

    const outcomeEmoji = { placed: "✅", skipped: "⏭️", error: "❌", dry_run: "🔵" }[result.status];
    log("info", `${outcomeEmoji} [${label}] ${trade.side} ${trade.marketTitle} @ ${trade.price} ($${trade.usdValue.toFixed(0)}) → ${result.status}${result.reason ? `: ${result.reason}` : result.costUsd ? ` $${result.costUsd.toFixed(2)}` : ""}`);

    if (result.status === "placed") {
      stats.placed++;
      const url = trade.marketSlug ? `https://polymarket.com/event/${trade.marketSlug}` : "https://polymarket.com";
      await tg(
        `✅ *Order placed*\n\n` +
        `👤 *Trader:* ${label}\n` +
        `📊 *Market:* ${trade.marketTitle}\n` +
        `📈 *${trade.outcome}* @ ${(trade.price * 100).toFixed(0)}¢\n` +
        `💵 *Cost:* $${result.costUsd?.toFixed(2)} (${result.copiedSize} contracts)\n` +
        `[View market](${url})`
      );
    } else if (result.status === "skipped") {
      stats.skipped++;
    } else if (result.status === "error") {
      stats.errors++;
      await tg(`❌ *Order error*\n👤 ${label}\n📊 ${trade.marketTitle}\n⚠️ ${result.reason}`);
    } else if (result.status === "dry_run") {
      stats.dryRuns++;
      const url = trade.marketSlug ? `https://polymarket.com/event/${trade.marketSlug}` : "https://polymarket.com";
      await tg(
        `🔵 *[DRY RUN] Would copy*\n\n` +
        `👤 *Trader:* ${label}\n` +
        `📊 *Market:* ${trade.marketTitle}\n` +
        `📈 *${trade.outcome}* @ ${(trade.price * 100).toFixed(0)}¢\n` +
        `💵 *Would spend:* $${result.costUsd?.toFixed(2)}\n` +
        `[View market](${url})`
      );
    }

    // Small delay between orders
    await new Promise(r => setTimeout(r, 500));
  }

  // Prune old copied trade IDs to avoid unbounded growth
  if (trader.copiedTrades.size > 1000) {
    const arr = Array.from(trader.copiedTrades);
    trader.copiedTrades = new Set(arr.slice(-500));
  }
}

export async function runMonitorLoop(traders: TrackedTrader[]): Promise<void> {
  if (traders.length === 0) {
    log("warn", "No traders to monitor — exiting.");
    return;
  }

  log("info", `Monitoring ${traders.length} traders, polling every ${config.pollIntervalMs / 1000}s`);
  if (config.dryRun) log("info", "DRY RUN mode — no real orders will be placed");

  // Status report interval
  const reportIntervalMs = 5 * 60 * 1000; // every 5 min
  let lastReport = Date.now();

  while (true) {
    stats.polls++;

    // Poll all traders in parallel
    await Promise.allSettled(
      traders.map(t =>
        pollTrader(t).catch(err => log("error", `Poll error for ${t.entry.address.slice(0, 8)}: ${err}`))
      )
    );

    // Periodic status log
    if (Date.now() - lastReport > reportIntervalMs) {
      const msg = `📊 polls:${stats.polls} newTrades:${stats.newTrades} placed:${stats.placed} dryRuns:${stats.dryRuns} skipped:${stats.skipped} errors:${stats.errors}`;
      log("info", msg);
      await tg(`📊 *Copy Bot status*\n\n${msg.replace(/(\w+):/g, "*$1*:")}`);;
      lastReport = Date.now();
    }

    await new Promise(r => setTimeout(r, config.pollIntervalMs));
  }
}
