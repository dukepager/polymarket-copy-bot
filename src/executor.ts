/**
 * Executes copy trades on Polymarket via the CLOB client.
 */

import { ClobClient, Side } from "@polymarket/clob-client";
import { ethers } from "ethers";
import { config, log } from "./config.js";
import type { TraderTrade, CopyResult } from "./types.js";

let client: ClobClient | null = null;
let balance: number = 0;
let lastBalanceFetch = 0;
const BALANCE_TTL_MS = 60_000;

// Track our exposure per market (assetId → USD spent)
const marketExposure = new Map<string, number>();

async function getClient(): Promise<ClobClient> {
  if (client) return client;
  if (!config.polymarketPrivateKey) throw new Error("POLYMARKET_PRIVATE_KEY not configured");

  const wallet = new ethers.Wallet(config.polymarketPrivateKey);
  const funder = config.polymarketFunderAddress || wallet.address;

  const creds = config.polymarketApiKey ? {
    key: config.polymarketApiKey,
    secret: config.polymarketSecret,
    passphrase: config.polymarketPassphrase,
  } : undefined;

  client = new ClobClient(
    config.polymarketClobUrl,
    config.polygonChainId,
    wallet as any,
    creds as any,
    creds ? 2 : 0,
    funder
  );

  if (!creds) await client.createOrDeriveApiKey();
  log("info", "Polymarket CLOB client initialized");
  return client;
}

async function getAvailableBalance(): Promise<number> {
  const now = Date.now();
  if (now - lastBalanceFetch < BALANCE_TTL_MS) return balance;

  try {
    const c = await getClient();
    const resp = await c.getBalanceAllowance() as any;
    balance = parseFloat(resp?.balance ?? 0);
    lastBalanceFetch = now;
    log("debug", `Balance: $${balance.toFixed(2)} USDC`);
  } catch (err) {
    log("warn", `Balance fetch failed: ${err}`);
  }
  return balance;
}

function calcCopySize(trade: TraderTrade): { contracts: number; costUsd: number } | null {
  // Copy a fraction of the original trade, capped at maxTradeUsd
  const targetUsd = Math.min(
    trade.usdValue * config.copyFraction,
    config.maxTradeUsd
  );

  if (targetUsd < config.minTradeUsd) return null;
  if (trade.price <= 0 || trade.price >= 1) return null;

  const contracts = Math.floor(targetUsd / trade.price);
  const costUsd = contracts * trade.price;
  if (contracts < 1) return null;

  return { contracts, costUsd };
}

export async function executeCopy(trade: TraderTrade): Promise<CopyResult> {
  const base: Omit<CopyResult, "status" | "reason"> = { tradeId: trade.id, orderId: null };

  // Only copy BUY trades (selling requires owning the shares)
  if (trade.side !== "BUY") {
    return { ...base, status: "skipped", reason: "sell trade — skipping" };
  }

  // Calculate position size
  const sizing = calcCopySize(trade);
  if (!sizing) {
    return { ...base, status: "skipped", reason: `trade too small after scaling ($${(trade.usdValue * config.copyFraction).toFixed(2)} < $${config.minTradeUsd})` };
  }

  // Check market exposure cap
  const currentExposure = marketExposure.get(trade.assetId) ?? 0;
  if (currentExposure + sizing.costUsd > config.maxPositionUsd) {
    return { ...base, status: "skipped", reason: `market exposure cap reached ($${currentExposure.toFixed(0)} + $${sizing.costUsd.toFixed(0)} > $${config.maxPositionUsd})` };
  }

  if (config.dryRun) {
    log("info", `[DRY RUN] Would copy: BUY ${sizing.contracts} contracts of ${trade.marketTitle} @ ${trade.price} = $${sizing.costUsd.toFixed(2)}`);
    return {
      ...base,
      status: "dry_run",
      copiedSize: sizing.contracts,
      copiedPrice: trade.price,
      costUsd: sizing.costUsd,
    };
  }

  // Check balance
  const avail = await getAvailableBalance();
  if (avail < sizing.costUsd) {
    return { ...base, status: "skipped", reason: `insufficient balance ($${avail.toFixed(2)} < $${sizing.costUsd.toFixed(2)})` };
  }

  // Place the order
  try {
    const c = await getClient();
    const rawTickSize = await c.getTickSize(trade.assetId).catch(() => "0.01");
    const tickSize = typeof rawTickSize === "string" ? parseFloat(rawTickSize) : rawTickSize;
    const negRisk = await c.getNegRisk(trade.assetId).catch(() => false);

    // Round price to tick size
    const tickDecimals = -Math.log10(tickSize);
    const roundedPrice = parseFloat(trade.price.toFixed(tickDecimals));

    const resp = await c.createAndPostOrder({
      tokenID: trade.assetId,
      price: roundedPrice,
      side: Side.BUY,
      size: sizing.contracts,
      tickSize,
      negRisk,
    } as any) as any;

    const orderId = resp?.orderID || resp?.id || "unknown";
    log("info", `Order placed: ${orderId} — BUY ${sizing.contracts}x ${trade.marketTitle} @ ${roundedPrice}`);

    // Update exposure tracking
    marketExposure.set(trade.assetId, currentExposure + sizing.costUsd);
    // Invalidate balance cache
    lastBalanceFetch = 0;

    return {
      ...base,
      orderId,
      status: "placed",
      copiedSize: sizing.contracts,
      copiedPrice: roundedPrice,
      costUsd: sizing.costUsd,
    };
  } catch (err: any) {
    log("error", `Order failed for ${trade.marketTitle}: ${err?.message ?? err}`);
    return { ...base, status: "error", reason: String(err?.message ?? err) };
  }
}
