/*
 * TEST · runs your method on a few realistic requests, without Elyra.
 * Run it with: npm test
 * This script calls the agent's main run function with example wallet
 * addresses (or queries) and prints the Markdown reports to the console.
 */
import { run } from "./method.js";

// Example requests – replace with any wallet address or query you want to test.
const examples = [
  // A typical wallet address (Ethereum mainnet) – the agent will fetch its history.
  "0x742d35Cc6634C0532925a3b844Bc454e4438f44e",
  // Another address, possibly a DeFi user.
  "0xFE9e8709d3215310075d67E3ed32A380CCf451C8",
  // A simple query string that the method can interpret (e.g., token symbol).
  "ETH",
];

(async () => {
  for (const req of examples) {
    console.log("=== Request:", req, "===\n");
    try {
      const result = await run(req);
      console.log(result);
    } catch (e) {
      console.error("Error processing request", req, ":", e);
    }
    console.log("\n---\n");
  }
})();
