/**
 * Lesson 04 Step 04 (verify) - read-only. Reports PENDING (not PASS) while
 * the withdrawing cell is immature; verifies the committed claim afterwards.
 */
import { Report, fail } from "./lib/report";
import { ckb, connectDevnet, devnetSigner, findConsumingTransaction, getLiveCell, getTransactionStatus, readJson, rpc, toScript } from "./lib/devnet";
import { ACCOUNTS, FILES, epochFromHeader, epochReached, epochToString, epochValue } from "./lib/dao";
import { claimContext } from "./lib/claim";
import type { WithdrawRecord } from "./03-withdraw-prepare";
import type { ClaimRecord } from "./04-withdraw-final";

const report = new Report("04", "04", "DAO WITHDRAW PHASE 2 & CAPACITY RECOVERY (VERIFY)");

async function main() {
  const { client, identity } = await connectDevnet();
  const w = readJson<WithdrawRecord>(FILES.withdraw);
  report.section("ENVIRONMENT");
  report.kv("Chain / tip", `${identity.chain} / ${identity.tipNumber}`);
  if (!w) {
    report.check("Phase 1 record present", "FAIL", "run npm run withdraw-prepare");
    return report.finish(FILES.claimLog);
  }
  const ctx = await claimContext(w);
  const current = epochFromHeader((await rpc("get_tip_header")).epoch);
  const reached = epochReached(current, ctx.minimal);

  report.section("MATURITY");
  report.kv("Withdrawing cell", `${w.txHash.slice(0, 18)}...:${w.outputIndex}`);
  report.kv("Principal", ckb(ctx.capacity));
  report.kv("Max withdraw", `${ckb(ctx.max.max)} (compensation ${ckb(ctx.max.compensation)})`);
  report.kv("Since (absolute epoch)", "0x" + ctx.since.toString(16));
  report.kv("Earliest claim epoch", epochToString(ctx.minimal));
  report.kv("Current epoch", epochToString(current));
  report.kv("Remaining", reached ? "0 (mature)" : `${(epochValue(ctx.minimal) - epochValue(current)).toFixed(3)} epochs`);

  const claim = readJson<ClaimRecord>(FILES.claim);
  const withdrawing = await getLiveCell(w.txHash, w.outputIndex);

  if (!claim) {
    report.section("VALIDATION");
    report.expect("Withdrawing cell still live (funds safe)", withdrawing.status === "live");
    report.check(
      "Phase 2 withdrawal",
      "PENDING",
      reached ? "mature: run npm run withdraw-final" : "PENDING_MATURITY - resume: npm run withdraw-final"
    );
    report.evidence.pending = { reached, minimal: epochToString(ctx.minimal), current: epochToString(current) };
    return report.finish(FILES.claimLog);
  }

  const tx = await getTransactionStatus(claim.txHash);
  const raw = tx.transaction;
  const lock = (await devnetSigner(client, ACCOUNTS.depositor).getRecommendedAddressObj()).script;

  report.section("TRANSACTION");
  report.kv("Claim tx", claim.txHash);
  report.kv("Block", tx.blockNumber ?? "-");

  report.section("VALIDATION");
  report.expect("Phase 2 committed", tx.status === "committed", tx.status);
  report.expect("Withdrawing cell consumed", withdrawing.status !== "live");
  report.expect("Since = minimal absolute epoch", BigInt(raw.inputs[0].since) === ctx.since);
  report.expect("Header deps = [deposit, phase 1]", raw.header_deps[0] === ctx.depositHeader.hash && raw.header_deps[1] === ctx.withdrawHeader.hash);
  const received = raw.outputs
    .filter((o: { lock: never }) => toScript(o.lock).eq(lock))
    .reduce((s: bigint, o: { capacity: string }) => s + BigInt(o.capacity), 0n);
  const fee = ctx.max.max - received;
  report.kv("Received", ckb(received));
  report.kv("Fee", ckb(fee));
  report.expect("Received = principal + compensation - fee", received + fee === ctx.capacity + ctx.max.compensation && fee > 0n && fee < 100_000_000n);
  // The claimed CKB is ordinary spendable capacity: it may legitimately be spent
  // later (e.g. it funded the Step 05 security fixture), so report its fate.
  for (let i = 0; i < raw.outputs.length; i++) {
    const out = raw.outputs[i];
    report.expect(`Output ${i} is plain CKB to depositor`, !out.type && toScript(out.lock).eq(lock) && raw.outputs_data[i] === "0x");
    const live = await getLiveCell(claim.txHash, i);
    if (live.status === "live") {
      report.kv(`Output ${i} status`, "live");
    } else {
      const spent = await findConsumingTransaction({ txHash: claim.txHash, index: i }, lock);
      report.expect(`Output ${i} live or spent by a committed tx`, !!spent, spent ? `spent later by ${spent.txHash.slice(0, 18)}... (block ${spent.blockNumber})` : live.status);
    }
  }
  report.evidence.claim = { record: claim, block: tx.blockNumber, received, fee };
  report.finish(FILES.claimLog);
}

main().catch(error => fail(report, FILES.claimLog, error));
