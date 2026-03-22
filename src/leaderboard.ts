/**
 * Discovers and scores profitable traders from the Polymarket leaderboard.
 */

import { config, log } from "./config.js";
import { fetchLeaderboard } from "./api.js";
import type { LeaderboardEntry } from "./types.js";

export async function discoverTraders(): Promise<LeaderboardEntry[]> {
  log("info", `Fetching leaderboard (window=${config.leaderboardWindow}, max=${config.maxTraders * 2})...`);
  const entries = await fetchLeaderboard(config.leaderboardWindow, config.maxTraders * 2);
  log("info", `Got ${entries.length} leaderboard entries`);

  // Filter by PnL (the leaderboard doesn't expose win rate publicly)
  let candidates = entries.filter(e => e.pnl >= config.minTraderProfit);

  // Skip win rate filter if leaderboard doesn't include it (all entries will have winRate=0)
  const hasWinRate = candidates.some(e => e.winRate > 0);
  const qualified = hasWinRate
    ? candidates.filter(e => e.winRate >= config.minWinRate)
    : candidates;

  // Sort by PnL descending, take top N
  qualified.sort((a, b) => b.pnl - a.pnl);
  const selected = qualified.slice(0, config.maxTraders);

  if (selected.length === 0) {
    log("warn", "No traders met qualification criteria — lowering thresholds might help.");
  } else {
    log("info", `Selected ${selected.length} traders to copy:`);
    for (const t of selected) {
      const label = t.name || t.address.slice(0, 8) + "...";
      log("info", `  ${label}  P&L=$${t.pnl.toFixed(0)}  WR=${(t.winRate * 100).toFixed(0)}%  trades=${t.tradeCount}`);
    }
  }

  return selected;
}
