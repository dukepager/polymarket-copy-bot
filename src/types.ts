export interface LeaderboardEntry {
  address: string;       // proxy wallet
  name: string;          // display name (may be empty)
  pnl: number;           // total profit/loss in USD
  volume: number;        // total trading volume
  winRate: number;       // 0–1 (e.g. 0.62 = 62%)
  tradeCount: number;
}

export interface TraderTrade {
  id: string;            // unique trade ID
  txHash: string;
  assetId: string;       // token ID (YES or NO share) for CLOB
  marketSlug: string;    // for linking
  marketTitle: string;
  side: "BUY" | "SELL";
  outcome: string;       // "Yes" | "No"
  price: number;         // 0–1
  size: number;          // contracts
  usdValue: number;      // size * price
  timestamp: number;     // unix ms
  maker: string;         // trader wallet
}

export interface CopyResult {
  tradeId: string;
  orderId: string | null;
  status: "placed" | "skipped" | "error" | "dry_run";
  reason?: string;
  copiedSize?: number;
  copiedPrice?: number;
  costUsd?: number;
}

export interface TrackedTrader {
  entry: LeaderboardEntry;
  lastSeenTradeId: string | null;
  lastPollAt: number;
  copiedTrades: Set<string>;  // trade IDs we already copied
}
