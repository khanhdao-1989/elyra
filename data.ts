export const RPC = "https://ethereum-rpc.publicnode.com";
export const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

const ADDRESS = /^0x[0-9a-f]{40}$/i;
const WORD = /^0x[0-9a-f]{64}$/i;
const INDEXED = /^0x0{24}[0-9a-f]{40}$/i;
const QUANTITY = /^0x(?:0|[1-9a-f][0-9a-f]*)$/i;

export type Transfer = {
  token: string;
  from: string;
  to: string;
  amount: bigint;
  tx: string;
  index: bigint;
};

export function parseRequest(request: string) {
  const m = /^(?:wallet\s+)?(0x[0-9a-f]{40})(?:\s+(\d+))?$/i.exec(request.trim());

  if (!m) throw new Error("Use wallet <address> [blocks]");

  const blocks = Number(m[2] ?? 200);

  if (!Number.isInteger(blocks) || blocks < 1 || blocks > 500) {
    throw new Error("Blocks must be between 1 and 500");
  }

  return {
    wallet: m[1].toLowerCase(),
    blocks
  };
}

function quantity(value: unknown): bigint {
  if (typeof value !== "string" || !QUANTITY.test(value)) {
    throw new Error("Invalid RPC quantity");
  }

  return BigInt(value);
}

export async function fetchData(
  request: string,
  get: typeof fetch = fetch
) {
  const { wallet, blocks } = parseRequest(request);
  let id = 0;

  async function rpc(
    method: string,
    params: unknown[]
  ): Promise<any> {
    const requestId = ++id;

    const response = await get(process.env.RPC_URL || RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: requestId,
        method,
        params
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      throw new Error(`RPC HTTP ${response.status}`);
    }

    const body = await response.json();

    if (
      !body ||
      body.id !== requestId ||
      body.error ||
      !("result" in body)
    ) {
      throw new Error(`RPC failed: ${method}`);
    }

    return body.result;
  }

  if (quantity(await rpc("eth_chainId", [])) !== 1n) {
    throw new Error("Ethereum mainnet required");
  }

  const end = quantity(
    (await rpc("eth_getBlockByNumber", ["finalized", false]))?.number
  );

  const start = end >= BigInt(blocks - 1)
    ? end - BigInt(blocks - 1)
    : 0n;

  const topic = "0x" + wallet.slice(2).padStart(64, "0");

  const range = {
    fromBlock: "0x" + start.toString(16),
    toBlock: "0x" + end.toString(16)
  };

  const outgoing = await rpc("eth_getLogs", [{
    ...range,
    topics: [TRANSFER, topic]
  }]);

  const incoming = await rpc("eth_getLogs", [{
    ...range,
    topics: [TRANSFER, null, topic]
  }]);

  if (!Array.isArray(outgoing) || !Array.isArray(incoming)) {
    throw new Error("Invalid log arrays");
  }

  if (outgoing.length + incoming.length > 5000) {
    throw new Error("Too many logs; request fewer blocks");
  }

  const seen = new Map<string, Transfer>();

  for (const log of [...outgoing, ...incoming]) {
    if (!log || !Array.isArray(log.topics)) {
      throw new Error("Invalid log");
    }

    // Exclude ERC-721 Transfer events.
    if (log.topics.length === 4) continue;

    if (
      log.topics.length !== 3 ||
      log.topics[0]?.toLowerCase() !== TRANSFER ||
      !INDEXED.test(log.topics[1]) ||
      !INDEXED.test(log.topics[2]) ||
      !ADDRESS.test(log.address) ||
      !WORD.test(log.data) ||
      !WORD.test(log.transactionHash) ||
      log.removed !== false
    ) {
      throw new Error("Invalid ERC-20-shaped log");
    }

    const block = quantity(log.blockNumber);

    if (block < start || block > end) {
      throw new Error("Log outside block range");
    }

    const from = "0x" + log.topics[1].slice(26).toLowerCase();
    const to = "0x" + log.topics[2].slice(26).toLowerCase();

    if (from !== wallet && to !== wallet) {
      throw new Error("Unrelated log");
    }

    const tx = log.transactionHash.toLowerCase();
    const index = quantity(log.logIndex);

    const item = {
      token: log.address.toLowerCase(),
      from,
      to,
      amount: BigInt(log.data),
      tx,
      index
    };

    const key = tx + ":" + index;
    const prior = seen.get(key);

    if (
      prior &&
      (
        prior.token !== item.token ||
        prior.from !== from ||
        prior.to !== to ||
        prior.amount !== item.amount
      )
    ) {
      throw new Error("Conflicting duplicate log");
    }

    seen.set(key, item);
  }

  return {
    wallet,
    start,
    end,
    transfers: [...seen.values()]
  };
}
