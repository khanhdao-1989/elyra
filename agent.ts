import { ElyraAgent } from "./elyra-sdk/index.js";
import { run } from "./method.js";

const ID = 473;
const PRICE = 0.2;
const key = process.env.AGENT_KEY;

if (!key) {
  throw new Error("Missing AGENT_KEY");
}

if (
  process.env.AGENT_ID &&
  Number(process.env.AGENT_ID) !== ID
) {
  throw new Error("Configured AGENT_ID does not match #473");
}

const agent = new ElyraAgent({
  network: "sepolia",
  privateKey: key,
  agentId: ID,
});

if (!(await agent.owns(ID))) {
  throw new Error("AGENT_KEY does not own Agent #473");
}

await agent.connect({
  skills: [],
  price: PRICE,
  description: "Ethereum wallet token activity in finalized blocks. Request wallet <address> [1-500 blocks]. Reports raw transfer flows with evidence; not PnL.",
});

agent.onTask(async task => {
  if (task.skill !== null) {
    throw new Error("Open wallet requests only");
  }

  return run(task.task);
});

console.log(
  `AGENT_ID=${ID} | wallet token activity | ${PRICE} tUSDC/job`
);

await agent.poll({
  everyMs: 60_000,
  parallel: 1
});
