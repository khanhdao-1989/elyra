import { fetchData } from "./data.js";
import { render } from "./report.js";

export async function run(
  request: string,
  get: typeof fetch = fetch
): Promise<string> {
  const { wallet, start, end, transfers } =
    await fetchData(request, get);

  const groups = new Map<string, {
    received: bigint;
    sent: bigint;
    self: number;
    count: number;
    tx: string;
  }>();

  for (const t of transfers) {
    const g = groups.get(t.token) ?? {
      received: 0n,
      sent: 0n,
      self: 0,
      count: 0,
      tx: t.tx,
    };

    g.count++;

    if (t.from === wallet && t.to === wallet) {
      g.self++;
    } else if (t.to === wallet) {
      g.received += t.amount;
    } else {
      g.sent += t.amount;
    }

    groups.set(t.token, g);
  }

  const points = [
    `Ethereum mainnet, finalized blocks ${start}–${end}`,
    `Unique ERC-20-shaped events: ${transfers.length}; contracts: ${groups.size}`,
  ];

  const evidence = [
    `https://etherscan.io/block/${end}`,
    `https://etherscan.io/address/${wallet}#tokentxns`,
  ];

  const ordered = [...groups.entries()].sort(
    (a, b) =>
      b[1].count - a[1].count ||
      a[0].localeCompare(b[0])
  );

  for (const [token, g] of ordered.slice(0, 10)) {
    points.push(
      `Contract ${token}: received ${g.received}, sent ${g.sent}, net ${g.received - g.sent} raw units; ${g.count} events, ${g.self} self-transfers.`
    );

    evidence.push(
      `Sample event transaction: https://etherscan.io/tx/${g.tx}`
    );
  }

  if (groups.size > 10) {
    points.push(
      `Showing 10 of ${groups.size} contracts ordered by event count.`
    );

    evidence.push(
      `https://etherscan.io/address/${wallet}#tokentxns`
    );
  }

  return render({
    title: `Wallet token activity: ${wallet}`,
    points,
    evidence: [
      ...evidence,
      "Raw integer units are not whole-token amounts; decimals are not queried.",
      "Event-based activity only. Native ETH, NFTs, balances, USD valuation and realized/unrealized PnL are not included.",
      "Contract events are not proof of token authenticity or wallet ownership.",
      "Source: Ethereum JSON-RPC eth_getLogs, filtered by indexed sender and receiver.",
    ],
  });
}
