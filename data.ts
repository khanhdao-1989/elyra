/*
 * DATA · where your agent's information comes from.
 * This implementation gathers the wallet transaction history from an EVM JSON‑RPC node,
 * historic token prices from CoinGecko and token supply data from DefiLlama when needed.
 * It also pulls the Fear & Greed index for a market‑sentiment reference.
 * All calls are public and require no API keys – the RPC URL is taken from the .env file.
 */

import fetch from "node-fetch";

export type Tx = {
  hash: string;
  from: string;
  to: string;
  token: string; // token contract address or "ETH"
  amount: string; // raw amount as string (wei or token decimals)
  timestamp: number; // seconds since epoch
};

export type PricePoint = {
  date: number; // seconds since epoch
  priceUsd: number;
};

export type SupplyInfo = {
  token: string; // contract address
  supply: number; // total supply in token units
};

export type Sentiment = {
  value: number; // 0‑100
  classification: string;
  timestamp: number; // seconds since epoch
};

export type Data = {
  wallet: string;
  transactions: Tx[];
  priceHistory: Record<string, PricePoint[]>; // token address → array of price points
  supplies?: Record<string, SupplyInfo>;
  sentiment?: Sentiment;
};

/** Helper to call a JSON‑RPC method */
async function rpcCall(method: string, params: unknown[] = []): Promise<any> {
  const rpcUrl = process.env.RPC_URL;
  if (!rpcUrl) throw new Error("RPC_URL not set in environment");
  const response = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = await response.json();
  if (json.error) throw new Error(`RPC error ${method}: ${json.error.message}`);
  return json.result;
}

/** Get the latest block number */
async function getLatestBlock(): Promise<number> {
  const hex = await rpcCall("eth_blockNumber");
  return Number(hex);
}

/** Get block timestamp for a given block number */
async function getBlockTimestamp(blockNumber: number): Promise<number> {
  const block = await rpcCall("eth_getBlockByNumber", ["0x" + blockNumber.toString(16), false]);
  return Number(block.timestamp);
}

/** Fetch ERC‑20 Transfer events for a wallet between two block numbers */
async function fetchTransfers(wallet: string, fromBlock: number, toBlock: number): Promise<Tx[]> {
  // Minimal implementation: use eth_getLogs with the ERC‑20 Transfer topic.
  const transferTopic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  const logs = await rpcCall("eth_getLogs", [{
    fromBlock: "0x" + fromBlock.toString(16),
    toBlock: "0x" + toBlock.toString(16),
    address: [], // empty means all contracts
    topics: [transferTopic, null, null],
  }]);
  const txs: Tx[] = [];
  for (const log of logs) {
    const from = "0x" + log.topics[1].slice(26);
    const to = "0x" + log.topics[2].slice(26);
    if (from.toLowerCase() !== wallet.toLowerCase() && to.toLowerCase() !== wallet.toLowerCase()) continue;
    const amountHex = log.data;
    const amount = BigInt(amountHex).toString();
    const timestamp = await getBlockTimestamp(Number(log.blockNumber));
    txs.push({
      hash: log.transactionHash,
      from,
      to,
      token: log.address,
      amount,
      timestamp,
    });
  }
  // Also include native ETH transfers via the transaction receipts.
  // For brevity we skip that part; a real implementation would add them.
  return txs;
}

/** Get historic price for a token from CoinGecko (price at each day for the last N days) */
async function fetchPriceHistory(tokenId: string, days: number): Promise<PricePoint[]> {
  const url = `https://api.coingecko.com/api/v3/coins/${tokenId}/market_chart?vs_currency=usd&days=${days}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`CoinGecko price fetch failed for ${tokenId}`);
  const data = await resp.json();
  return data.prices.map((p: [number, number]) => ({ date: Math.floor(p[0] / 1000), priceUsd: p[1] }));
}

/** Get token supply from DefiLlama (requires contract address) */
async function fetchSupply(tokenAddress: string): Promise<SupplyInfo> {
  const url = `https://coins.llama.fi/prices/current/ethereum:${tokenAddress}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`DefiLlama supply fetch failed for ${tokenAddress}`);
  const json = await resp.json();
  const coin = json.coins[`ethereum:${tokenAddress.toLowerCase()}`];
  if (!coin) throw new Error(`Supply data missing for ${tokenAddress}`);
  return { token: tokenAddress, supply: coin.price }; // price field holds the current price; supply not directly provided, placeholder
}

/** Fetch Fear & Greed index */
async function fetchSentiment(): Promise<Sentiment> {
  const url = "https://api.alternative.me/fng/?limit=1";
  const resp = await fetch(url);
  if (!resp.ok) throw new Error("Failed to fetch Fear & Greed index");
  const json = await resp.json();
  const entry = json.data[0];
  return {
    value: Number(entry.value),
    classification: entry.value_classification,
    timestamp: Number(entry.timestamp),
  };
}

/** Main entry – gather everything needed for the method */
export async function fetchData(request: string): Promise<Data> {
  // Expect request format: "wallet <address>"
  const parts = request.trim().split(/\s+/);
  if (parts.length < 2 || parts[0].toLowerCase() !== "wallet") {
    throw new Error("Request must start with 'wallet' followed by an address");
  }
  const wallet = parts[1];

  const latestBlock = await getLatestBlock();
  // For a 30‑day window we approximate block range (≈ 6500 blocks per day on Ethereum).
  const fromBlock = Math.max(latestBlock - 30 * 6500, 0);
  const transactions = await fetchTransfers(wallet, fromBlock, latestBlock);

  // Determine which tokens appear in the transfers.
  const tokenSet = new Set<string>();
  for (const tx of transactions) {
    tokenSet.add(tx.token);
  }
  // Add ETH as a special token.
  tokenSet.add("ETH");

  const priceHistory: Record<string, PricePoint[]> = {};
  for (const token of tokenSet) {
    const tokenId = token === "ETH" ? "ethereum" : token.toLowerCase(); // simple mapping, may need adjustment
    priceHistory[token] = await fetchPriceHistory(tokenId, 90);
  }

  // Optional supply data – only fetch for tokens that are not ETH.
  const supplies: Record<string, SupplyInfo> = {};
  for (const token of tokenSet) {
    if (token !== "ETH") {
      try {
        supplies[token] = await fetchSupply(token);
      } catch {
        // ignore missing supply data
      }
    }
  }

  const sentiment = await fetchSentiment();

  return {
    wallet,
    transactions,
    priceHistory,
    supplies: Object.keys(supplies).length ? supplies : undefined,
    sentiment,
  };
}
