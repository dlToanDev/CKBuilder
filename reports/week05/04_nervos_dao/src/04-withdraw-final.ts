/**
 * Lesson 04 Step 04 (action) - withdraw phase 2. Resumable: it only
 * broadcasts when the chain has reached the claim epoch; otherwise it reports
 * PENDING_MATURITY and exits without sending anything.
 */
import { Report, fail } from "./lib/report";
import { capacityFlow, ckb, connectDevnet, devnetSigner, readJson, rpc, waitForCommit, writeJson } from "./lib/devnet";
import { ACCOUNTS, FILES, epochFromHeader, epochReached, epochToString, epochValue } from "./lib/dao";
import { buildClaimTx, claimContext } from "./lib/claim";
import type { WithdrawRecord } from "./03-withdraw-prepare";

export type ClaimRecord = {
  txHash: string;
  since: string;
  claimEpoch: string;
  principal: string;
  maxWithdraw: string;
  compensation: string;
  fee: string;
  received: string;
};

const report = new Report("04", "04", "DAO WITHDRAW PHASE 2 (ACTION)");
const LOG = "data/logs/04-withdraw-final-action.json";

async function main() {
  const existing = readJson<ClaimRecord>(FILES.claim);
  if (existing) {
    report.section("TRANSACTION");
    report.kv("Existing claim", existing.txHash);
    report.check("Phase 2 already recorded", "SKIPPED", "no new transaction sent");
    return report.finish(LOG);
  }
  const w = readJson<WithdrawRecord>(FILES.withdraw);
  if (!w) throw new Error("Missing phase 1 record; run npm run withdraw-prepare");

  const { client } = await connectDevnet();
  const ctx = await claimContext(w);
  const tip = await rpc("get_tip_header");
  const current = epochFromHeader(tip.epoch);

  report.section("MATURITY");
  report.kv("Earliest claim epoch", epochToString(ctx.minimal));
  report.kv("Current epoch", epochToString(current));
  // Since is checked against the epoch of the block that will include the tx,
  // so the current tip epoch must already satisfy it.
  if (!epochReached(current, ctx.minimal)) {
    report.kv("Remaining", `${(epochValue(ctx.minimal) - epochValue(current)).toFixed(3)} epochs`);
    report.check("Phase 2 broadcast", "PENDING", "PENDING_MATURITY - nothing sent");
    report.note("Resume later with: npm run withdraw-final");
    return report.finish(LOG);
  }

  const signer = devnetSigner(client, ACCOUNTS.depositor);
  const { tx } = await buildClaimTx(client, signer, w);
  const flow = await capacityFlow(tx, client); // inputs = principal (DAO profit is not a cell)
  const received = tx.outputs.reduce((s, o) => s + o.capacity, 0n);
  const fee = ctx.max.max - received;
  if (received > ctx.max.max) throw new Error("Output exceeds maximum withdraw");

  const txHash = await signer.sendTransaction(tx);
  const record: ClaimRecord = {
    txHash,
    since: "0x" + ctx.since.toString(16),
    claimEpoch: epochToString(ctx.minimal),
    principal: ctx.capacity.toString(),
    maxWithdraw: ctx.max.max.toString(),
    compensation: ctx.max.compensation.toString(),
    fee: fee.toString(),
    received: received.toString(),
  };
  writeJson(FILES.claim, record);

  report.section("TRANSACTION");
  report.kv("Tx hash", txHash);
  report.kv("Principal", ckb(ctx.capacity));
  report.kv("Compensation", ckb(ctx.max.compensation));
  report.kv("Fee", ckb(fee));
  report.kv("Received", ckb(received));
  report.evidence.flow = flow;
  const commit = await waitForCommit(txHash);
  report.expect("Phase 2 committed", commit.status === "committed");
  report.finish(LOG);
}

main().catch(error => fail(report, LOG, error));
