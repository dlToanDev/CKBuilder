/**
 * One-time setup: mint an isolated xUDT "DEMO" token owned by dApp Account #8,
 * so the dApp can demonstrate real token transfers without touching the
 * Lesson 01 (CKBA) or Lesson 02 (CKBE) assets. Idempotent: skips when the
 * record exists or when DEMO cells are already live.
 */
import fs from "node:fs";
import { ccc } from "@ckb-ccc/core";

import { createDevnetClient, identifyNetwork, rawRpc, SCRIPTS } from "../src/services/client";
import { encodeUdtAmount } from "../src/services/format";
import { devSigner } from "./node-signer";

const RPC = process.env.CKB_RPC_URL ?? "http://127.0.0.1:8114";
const RECORD = "data/demo-token-record.json";
export const DEMO = { symbol: "DEMO", name: "CKBuilder dApp Demo Token", decimals: 8, supply: 1_000_000n, account: 8 };

async function main() {
  const net = await identifyNetwork(RPC);
  if (!net.ok) throw new Error(net.reason);
  if (fs.existsSync(RECORD)) {
    console.info("DEMO token already minted:", JSON.parse(fs.readFileSync(RECORD, "utf8")).txHash, "(SKIPPED)");
    return;
  }
  const client = await createDevnetClient(RPC);
  const signer = devSigner(client, DEMO.account);
  const lock = (await signer.getRecommendedAddressObj()).script;
  const xudt = SCRIPTS.xudt();
  // xUDT owner mode: args = owner lock hash (32 B) + flags u32 LE (0 = no extension)
  const type = ccc.Script.from({ codeHash: xudt.codeHash, hashType: xudt.hashType, args: lock.hash() + "00000000" });

  const live = await rawRpc<{ objects: unknown[] }>(RPC, "get_cells", [
    { script: { code_hash: type.codeHash, hash_type: type.hashType, args: type.args }, script_type: "type", script_search_mode: "exact" }, "asc", "0x1",
  ]);
  if (live.objects.length > 0) throw new Error("DEMO cells already live but record missing; restore the record instead of minting again");

  const raw = DEMO.supply * 10n ** BigInt(DEMO.decimals);
  const tx = ccc.Transaction.from({ outputs: [{ lock, type }], outputsData: [encodeUdtAmount(raw)] });
  await tx.addCellDepInfos(client, xudt.cellDeps);
  await tx.completeInputsByCapacity(signer); // owner lock in inputs = mint authorization
  await tx.completeFeeBy(signer);
  const txHash = await signer.sendTransaction(tx);
  const record = { txHash, typeHash: type.hash(), args: type.args, owner: lock.args, rawSupply: raw.toString(), ...DEMO, supply: DEMO.supply.toString() };
  fs.mkdirSync("data", { recursive: true });
  fs.writeFileSync(RECORD, JSON.stringify(record, null, 2) + "\n");

  for (let i = 0; i < 60; i++) {
    const r = await rawRpc<{ tx_status: { status: string } }>(RPC, "get_transaction", [txHash]);
    if (r.tx_status.status === "committed") {
      console.info(`DEMO minted: ${DEMO.supply} DEMO to #${DEMO.account}, tx ${txHash}, type hash ${type.hash()}`);
      return;
    }
    await new Promise(res => setTimeout(res, 2000));
  }
  throw new Error(`Mint ${txHash} not committed in time`);
}

if (process.argv[1]?.endsWith("setup-demo-token.ts")) {
  main().catch(e => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
