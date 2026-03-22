/**
 * Polymarket Data API client
 * Base URL: https://data-api.polymarket.com
 */

import { config, log } from "./config.js";
import type { LeaderboardEntry, TraderTrade } from "./types.js";

async function get(path: string, params?: Record<string, string | number>): Promise<any> {
  const url = new URL(path, config.polymarketDataApi);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, String(v));
    }
  }

  const res = await fetch(url.toString(), {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status} ${url.pathname}: ${text.slice(0, 200)}`);
  }

  return res.json();
}

// ─── Leaderboard ────────────────────────────────────────────────────────────
// POST /v1/leaderboard  timePeriod: DAY|WEEK|MONTH|ALL  orderBy: PNL|VOL

const PERIOD_MAP: Record<string, string> = {
  all: "ALL",
  monthly: "MONTH",
  weekly: "WEEK",
};

export async function fetchLeaderboard(
  window: "all" | "monthly" | "weekly" = "monthly",
  limit = 50
): Promise<LeaderboardEntry[]> {
  let raw: any[];
  const timePeriod = PERIOD_MAP[window] ?? "MONTH";
  try {
    const data = await get("/v1/leaderboard", { timePeriod, orderBy: "PNL", limit });
    raw = Array.isArray(data) ? data : data?.data ?? data?.leaderboard ?? [];
  } catch (err) {
    log("warn", `Leaderboard fetch failed: ${err}`);
    return [];
  }

  return raw.map((e: any): LeaderboardEntry => ({
    address: (e.proxyWallet || e.address || e.wallet || "").toLowerCase(),
    name: e.userName || e.name || e.pseudonym || "",
    pnl: parseFloat(e.pnl ?? e.profit ?? e.profitLoss ?? 0),
    volume: parseFloat(e.vol ?? e.volume ?? e.totalVolume ?? 0),
    // Win rate is not in the leaderboard response — will be 0 unless enriched
    winRate: parseFloat(e.winRate ?? 0),
    tradeCount: parseInt(e.tradesCount ?? e.numTrades ?? e.trades ?? 0),
  })).filter(e => e.address.length > 0);
}

// ─── Trader profile (for win rate when leaderboard is thin) ─────────────────
// Not publicly available without auth — returns empty; win rate filter is skipped if 0

export async function fetchProfile(_address: string): Promise<Partial<LeaderboardEntry>> {
  return {};
}

// ─── Trader's recent trades ──────────────────────────────────────────────────

export async function fetchTraderTrades(
  maker: string,
  limit = 20
): Promise<TraderTrade[]> {
  let raw: any[];
  try {
    // data-api uses `maker` query param for proxy wallet filtering
    const data = await get("/trades", { maker, limit, offset: 0 });
    raw = Array.isArray(data) ? data : data?.data ?? [];
  } catch (err) {
    log("warn", `Trade fetch failed for ${maker.slice(0, 8)}: ${err}`);
    return [];
  }

  return raw.map((t: any): TraderTrade => {
    const size = parseFloat(t.size ?? t.amount ?? 0);
    const price = parseFloat(t.price ?? 0);
    return {
      id: t.id || t.transactionHash || "",
      txHash: t.transactionHash || "",
      assetId: t.asset || t.asset_id || t.assetId || t.tokenId || "",
      marketSlug: t.eventSlug || t.slug || "",
      marketTitle: t.title || t.market || "Unknown",
      side: (t.side || "BUY").toUpperCase() as "BUY" | "SELL",
      outcome: t.outcome || "Yes",
      price,
      size,
      usdValue: size * price,
      // timestamp is Unix seconds from data-api
      timestamp: t.timestamp ? t.timestamp * 1000 : Date.now(),
      maker: (t.proxyWallet || t.maker || maker).toLowerCase(),
    };
  }).filter(t => t.id && t.assetId);
}

// ─── Market status check ─────────────────────────────────────────────────────

export async function isMarketOpen(slug: string): Promise<boolean> {
  if (!slug) return false;
  try {
    const data = await get("/markets", { slug });
    const market = Array.isArray(data) ? data[0] : data;
    const status = market?.active ?? market?.status;
    if (typeof status === "boolean") return status;
    return String(status).toLowerCase() === "open" || String(status).toLowerCase() === "active";
  } catch {
    return true; // optimistic — let the CLOB reject it if closed
  }
}
