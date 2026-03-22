import dotenv from "dotenv";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
dotenv.config({ path: join(__dirname, "..", ".env") });

function required(name: string): string {
  const val = process.env[name];
  if (!val) throw new Error(`Missing required env var: ${name}`);
  return val;
}

function optional(name: string, fallback: string): string {
  return process.env[name] || fallback;
}

export const config = {
  // Trading credentials
  polymarketPrivateKey: process.env.POLYMARKET_PRIVATE_KEY || "",
  polymarketFunderAddress: process.env.POLYMARKET_FUNDER_ADDRESS || undefined,
  polymarketApiKey: process.env.POLYMARKET_API_KEY || "",
  polymarketSecret: process.env.POLYMARKET_SECRET || "",
  polymarketPassphrase: process.env.POLYMARKET_PASSPHRASE || "",

  // Copy settings
  copyFraction: parseFloat(optional("COPY_FRACTION", "0.05")),
  maxTradeUsd: parseFloat(optional("MAX_TRADE_USD", "25")),
  minTradeUsd: parseFloat(optional("MIN_TRADE_USD", "2")),
  maxPositionUsd: parseFloat(optional("MAX_POSITION_USD", "100")),

  // Trader qualification
  minTraderProfit: parseFloat(optional("MIN_TRADER_PROFIT", "500")),
  minWinRate: parseFloat(optional("MIN_WIN_RATE", "0.55")),
  minTradeCount: parseInt(optional("MIN_TRADE_COUNT", "10")),
  leaderboardWindow: optional("LEADERBOARD_WINDOW", "monthly") as "all" | "monthly" | "weekly",

  // Bot operation
  pollIntervalMs: parseInt(optional("POLL_INTERVAL_MS", "30000")),
  maxTraders: parseInt(optional("MAX_TRADERS", "20")),
  dryRun: optional("DRY_RUN", "true") !== "false",
  logLevel: optional("LOG_LEVEL", "info") as "debug" | "info" | "warn" | "error",

  // API
  polymarketDataApi: "https://data-api.polymarket.com",
  polymarketClobUrl: "https://clob.polymarket.com",
  polygonChainId: 137,
};

export function checkTradingConfig(): boolean {
  if (!config.polymarketPrivateKey) {
    log("warn", "POLYMARKET_PRIVATE_KEY not set — trading disabled");
    return false;
  }
  return true;
}

// Simple logger
const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
export function log(level: "debug" | "info" | "warn" | "error", msg: string, data?: any) {
  if (LEVELS[level] < LEVELS[config.logLevel]) return;
  const ts = new Date().toISOString().replace("T", " ").slice(0, 19);
  const prefix = { debug: "DBG", info: "INF", warn: "WRN", error: "ERR" }[level];
  const line = data ? `[${prefix}] ${ts} — ${msg} ${JSON.stringify(data)}` : `[${prefix}] ${ts} — ${msg}`;
  console.log(line);
}
