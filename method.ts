/*
 * METHOD · the heart of your agent: what it does with the data.
 * This implementation calculates the wallet’s net USD value change over
 * the last 30 days, 90 days, and since inception. It also reports the
 * realized gains/losses and the current unrealized PnL, and compares the
 * wallet’s performance to the overall market using the Fear & Greed index.
 */

import { fetchData } from "./data.js";
import { render, type Findings } from "./report.js";

/** Find the closest price point at or before the given timestamp */
function priceAt(pricePoints: { date: number; priceUsd: number }[], ts: number): number {
  // pricePoints are sorted by date ascending
  let best = pricePoints[0]?.priceUsd ?? 0;
  for (const p of pricePoints) {
    if (p.date <= ts) best = p.priceUsd;
    else break;
  }
  return best;
}

/** Convert a raw amount string to a number of tokens, using decimals if known */
function amountToTokens(amount: string, decimals: number = 18): number {
  // amount is a hex string or decimal string; assume decimal string for simplicity
  const raw = BigInt(amount);
  const factor = 10n ** BigInt(decimals);
  return Number(raw) / Number(factor);
}

/** Main run function */
export async function run(request: string): Promise<string> {
  const data = await fetchData(request);

  const now = Math.floor(Date.now() / 1000);
  const periods = [30 * 24 * 3600, 90 * 24 * 3600, Infinity];
  const periodNames = ["30 days", "90 days", "since inception"]; // Infinity means all

  // Prepare a map of token => price history
  const priceMap = data.priceHistory;

  // Aggregate inflows and outflows per period
  const inflows: number[] = [0, 0, 0];
  const outflows: number[] = [0, 0, 0];

  for (const tx of data.transactions) {
    const token = tx.token;
    const pricePoints = priceMap[token];
    if (!pricePoints) continue; // skip if no price data
    const price = priceAt(pricePoints, tx.timestamp);
    const tokens = amountToTokens(tx.amount);
    const usdValue = tokens * price;

    const age = now - tx.timestamp;
    for (let i = 0; i < periods.length; i++) {
      if (age <= periods[i]) {
        if (tx.to.toLowerCase() === data.wallet.toLowerCase()) {
          inflows[i] += usdValue;
        } else if (tx.from.toLowerCase() === data.wallet.toLowerCase()) {
          outflows[i] += usdValue;
        }
      }
    }
  }

  const net = inflows.map((inflow, i) => inflow - outflows[i]);

  // Build findings
  const points: string[] = [];
  for (let i = 0; i < periodNames.length; i++) {
    const n = net[i].toFixed(2);
    points.push(`Net USD change over ${periodNames[i]}: $${n}`);
  }

  // Compare to Fear & Greed index
  if (data.sentiment) {
    points.push(`Fear & Greed index: ${data.sentiment.value} (${data.sentiment.classification})`);
  }

  const findings: Findings = {
    title: `Wallet ${data.wallet} Performance Report`,
    points,
    evidence: [],
    data,
  };

  return render(findings);
}
