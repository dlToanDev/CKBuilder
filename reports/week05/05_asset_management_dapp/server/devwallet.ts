/**
 * Local Devnet dev-wallet signer (development only).
 *
 * Why a backend: browser wallets (JoyID, MetaMask/Omnilock, ...) cannot sign
 * for a private local OffCKB chain, and private keys must never be shipped in
 * frontend code. This service keeps the dedicated Devnet keys in
 * ~/.config/offckb/devnet-account-<n>.key and only:
 *   - listens on 127.0.0.1,
 *   - signs for an allow-list of dedicated Devnet accounts,
 *   - refuses unless the node reports chain ckb_dev (not Mainnet/Testnet),
 *   - rejects cross-origin browser requests,
 *   - never logs keys or full transactions.
 */
import http from "node:http";
import { JsonRpcTransformers } from "@ckb-ccc/core/advanced";

import { createDevnetClient, identifyNetwork } from "../src/services/client";
import { DevnetKeySigner, devKey } from "../scripts/node-signer";

const PORT = Number(process.env.DEVWALLET_PORT ?? 5174);
const RPC_URL = process.env.CKB_RPC_URL ?? "http://127.0.0.1:8114";
const LABELS: Record<number, string> = {
  5: "Spore owner (Lesson 03)",
  6: "Spore recipient (Lesson 03)",
  7: "DAO depositor (Lesson 04)",
  8: "dApp demo account",
};
export const ALLOWED_ACCOUNTS = Object.keys(LABELS).map(Number);
const ALLOWED_ORIGINS = new Set(["http://127.0.0.1:5173", "http://localhost:5173", "http://127.0.0.1:4173", "http://localhost:4173"]);
const MAX_BODY = 512 * 1024;

/** Pure request guard, exported for unit tests. */
export function checkRequest(origin: string | undefined, account: unknown): string | undefined {
  if (origin && !ALLOWED_ORIGINS.has(origin)) return `Origin ${origin} not allowed`;
  if (typeof account !== "number" || !ALLOWED_ACCOUNTS.includes(account)) return "Account not in dev-wallet allow-list";
  return undefined;
}

async function main() {
  const network = await identifyNetwork(RPC_URL);
  if (!network.ok) throw new Error(`Dev wallet refuses to start: ${network.reason}`);
  const client = await createDevnetClient(RPC_URL);

  const signers = new Map<number, DevnetKeySigner>();
  const accounts: { account: number; label: string; address: string; publicKey: string }[] = [];
  for (const account of ALLOWED_ACCOUNTS) {
    const key = devKey(account);
    if (!key) continue;
    const signer = new DevnetKeySigner(client, key);
    signers.set(account, signer);
    accounts.push({ account, label: LABELS[account], address: (await signer.getRecommendedAddressObj()).toString(), publicKey: signer.publicKey });
  }

  const send = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };

  const server = http.createServer(async (req, res) => {
    try {
      const origin = req.headers.origin;
      if (origin && !ALLOWED_ORIGINS.has(origin)) return send(res, 403, { error: "Origin not allowed" });

      if (req.method === "GET" && req.url === "/devwallet/accounts") {
        return send(res, 200, { chain: network.chain, accounts });
      }
      if (req.method === "POST" && req.url === "/devwallet/sign") {
        if (!String(req.headers["content-type"]).startsWith("application/json")) return send(res, 415, { error: "JSON required" });
        let size = 0;
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          size += (chunk as Buffer).length;
          if (size > MAX_BODY) return send(res, 413, { error: "Request too large" });
          chunks.push(chunk as Buffer);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        const problem = checkRequest(origin, body.account);
        if (problem) return send(res, 403, { error: problem });

        // Re-check the chain on every signature: never sign for another network.
        const live = await identifyNetwork(RPC_URL);
        if (!live.ok || live.genesisHash !== network.genesisHash) return send(res, 409, { error: "Network changed; refusing to sign" });

        const tx = JsonRpcTransformers.transactionTo(body.tx);
        const signed = await signers.get(body.account)!.signOnlyTransaction(tx);
        console.info(`[devwallet] signed tx ${signed.hash().slice(0, 18)}... for account #${body.account}`);
        return send(res, 200, { tx: JsonRpcTransformers.transactionFrom(signed) });
      }
      send(res, 404, { error: "Not found" });
    } catch (error) {
      send(res, 400, { error: error instanceof Error ? error.message.slice(0, 200) : "Bad request" });
    }
  });

  server.listen(PORT, "127.0.0.1", () => {
    console.info(`[devwallet] ${network.chain} genesis ${network.genesisHash.slice(0, 12)}...; accounts ${[...signers.keys()].map(a => "#" + a).join(", ")}`);
    console.info(`[devwallet] listening on http://127.0.0.1:${PORT} (local only)`);
  });
}

if (process.argv[1]?.endsWith("devwallet.ts")) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
