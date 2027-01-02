import assert from "node:assert/strict";
import {
  fetchData,
  parseRequest,
  TRANSFER
} from "./data.js";
import { run } from "./method.js";

const W = "0x" + "1".repeat(40);
const A = "0x" + "2".repeat(40);
const TOKEN = "0x" + "3".repeat(40);

const pad = (s: string) =>
  "0x" + s.slice(2).padStart(64, "0");

function log(
  from: string,
  to: string,
  amount: bigint,
  index: number
) {
  return {
    address: TOKEN,
    topics: [TRANSFER, pad(from), pad(to)],
    data: "0x" + amount.toString(16).padStart(64, "0"),
    transactionHash: "0x" + "a".repeat(64),
    logIndex: "0x" + index.toString(16),
    blockNumber: "0x3e8",
    removed: false,
  };
}

function mock(
  out: unknown = [],
  incoming: unknown = [],
  chain = "0x1",
  status = 200
): typeof fetch {
  return async (_url, options) => {
    const req = JSON.parse(String(options?.body));
    let result: unknown;

    switch (req.method) {
      case "eth_chainId":
        result = chain;
        break;

      case "eth_getBlockByNumber":
        assert.deepEqual(
          req.params,
          ["finalized", false]
        );

        result = { number: "0x3e8" };
        break;

      case "eth_getLogs": {
        const f = req.params[0];

        assert.equal(f.toBlock, "0x3e8");
        assert.equal(f.fromBlock, "0x321");

        const sending = f.topics.length === 2;

        assert.deepEqual(
          f.topics,
          sending
            ? [TRANSFER, pad(W)]
            : [TRANSFER, null, pad(W)]
        );

        result = sending ? out : incoming;
        break;
      }

      default:
        throw new Error("Unexpected RPC method");
    }

    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: req.id,
        result
      }),
      { status }
    );
  };
}

let count = 0;

async function test(
  name: string,
  fn: () => unknown
) {
  await fn();
  console.log("PASS:", name);
  count++;
}

await test("Wallet syntax", () =>
  assert.deepEqual(
    parseRequest("wallet " + W),
    { wallet: W, blocks: 200 }
  )
);

await test("Bare address and custom range", () =>
  assert.equal(parseRequest(W + " 500").blocks, 500)
);

await test("Reject invalid input", () => {
  for (const s of [
    "ETH",
    "wallet 0x123",
    W + " 501",
    W + " 0"
  ]) {
    assert.throws(() => parseRequest(s));
  }
});

await test("Chain validation", () =>
  assert.rejects(
    () => fetchData(W, mock([], [], "0xaa36a7")),
    /mainnet/
  )
);

await test("Incoming and outgoing net", async () => {
  const r = await run(
    W,
    mock([log(W,A,4n,1)], [log(A,W,10n,2)])
  );

  assert.match(r, /received 10, sent 4, net 6 raw units/);
  assert.match(r, /Evidence: https:\/\/etherscan.io/);
});

await test("Self transfer deduplication", async () => {
  const l = log(W,W,10n,1);
  const r = await run(W, mock([l], [l]));

  assert.match(r, /Unique ERC-20-shaped events: 1/);
  assert.match(r, /received 0, sent 0, net 0 raw units/);
  assert.match(r, /1 self-transfers/);
});

await test("NFT excluded", async () => {
  const l = log(A,W,1n,1);
  l.topics.push(pad("0x1"));

  assert.equal(
    (await fetchData(W, mock([], [l]))).transfers.length,
    0
  );
});

await test("No events", async () =>
  assert.match(
    await run(W, mock()),
    /events: 0; contracts: 0/
  )
);

await test("BigInt precision", async () => {
  const n = 123456789012345678901234567890n;

  assert.match(
    await run(W, mock([], [log(A,W,n,1)])),
    new RegExp("received " + n)
  );
});

await test("Unrelated event rejected", () =>
  assert.rejects(
    () => fetchData(W, mock([log(A,A,1n,1)])),
    /Unrelated/
  )
);

await test("Malformed data rejected", () =>
  assert.rejects(
    () => fetchData(
      W,
      mock([{ ...log(W,A,1n,1), data: "0x" }])
    ),
    /Invalid/
  )
);

await test("Conflicting duplicate rejected", () =>
  assert.rejects(
    () => fetchData(
      W,
      mock([log(W,W,1n,1)], [log(W,W,2n,1)])
    ),
    /Conflicting/
  )
);

await test("HTTP 429 reported", () =>
  assert.rejects(
    () => fetchData(W, mock([], [], "0x1", 429)),
    /HTTP 429/
  )
);

console.log(`${count}/${count} tests passed (mocked RPC)`);
