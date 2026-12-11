/**
 * Lesson 03 Step 03 (verify) - read-only verification of the Spore transfer.
 */
import { Report, fail } from "./lib/report";
import {
  ckb,
  connectDevnet,
  devnetSigner,
  getLiveCell,
  getTransactionStatus,
  readJson,
  rpc,
  toScript,
} from "./lib/devnet";
import { ACCOUNTS, FILES, decodeSporeData } from "./lib/spore";
import type { MintRecord } from "./02-mint";
import type { TransferRecord } from "./03-transfer";

const report = new Report("03", "03", "SPORE TRANSFER (VERIFY)");

async function main() {
  const { client, identity } = await connectDevnet();
  const mint = readJson<MintRecord>(FILES.mint("lifecycle"));
  const transfer = readJson<TransferRecord>(FILES.transfer);
  const melt = readJson<{ txHash: string }>(FILES.melt);

  report.section("ENVIRONMENT");
  report.kv("Chain / tip", `${identity.chain} / ${identity.tipNumber}`);
  if (!mint || !transfer) {
    report.check("Transfer record present", "FAIL", "run npm run transfer");
    return report.finish(FILES.transferLog);
  }

  const fromLock = (await devnetSigner(client, ACCOUNTS.owner).getRecommendedAddressObj()).script;
  const toLock = (await devnetSigner(client, ACCOUNTS.recipient).getRecommendedAddressObj()).script;

  const tx = await getTransactionStatus(transfer.txHash);
  const raw = tx.transaction;

  report.section("TRANSACTION");
  report.kv("Spore ID", transfer.sporeId);
  report.kv("Tx hash", transfer.txHash);
  report.kv("Block", tx.blockNumber ?? "-");
  report.kv("From", `#${transfer.fromAccount} ${transfer.fromLockArgs}`);
  report.kv("To", `#${transfer.toAccount} ${transfer.toLockArgs}`);

  report.section("VALIDATION");
  report.expect("Transfer committed", tx.status === "committed", tx.status);

  const consumesMint = raw.inputs.some(
    (i: { previous_output: { tx_hash: string; index: string } }) =>
      i.previous_output.tx_hash === mint.txHash && Number(i.previous_output.index) === mint.outputIndex
  );
  const oldCell = await getLiveCell(mint.txHash, mint.outputIndex);
  report.expect("Original cell consumed", consumesMint && oldCell.status !== "live", `input of transfer, now ${oldCell.status}`);

  const output = raw.outputs[transfer.outputIndex];
  const data: string = raw.outputs_data[transfer.outputIndex];
  const mintTx = await getTransactionStatus(mint.txHash);
  const mintOutput = mintTx.transaction.outputs[mint.outputIndex];
  const mintData: string = mintTx.transaction.outputs_data[mint.outputIndex];

  const type = toScript(output.type);
  const lock = toScript(output.lock);
  report.expect("Recipient lock matches #6", lock.eq(toLock) && !lock.eq(fromLock));
  report.expect("Spore ID unchanged", type.args === mint.sporeId && type.eq(toScript(mintOutput.type)));
  report.expect("Content unchanged (byte-identical)", data === mintData, decodeSporeData(data).content.slice(0, 30) + "...");
  report.expect("Spore capacity unchanged", output.capacity === mintOutput.capacity, ckb(BigInt(output.capacity)));
  const sporeOutputs = raw.outputs.filter((o: { type: unknown }) => o.type && toScript(o.type as never).eq(type));
  report.expect("Exactly one Spore output (no duplication)", sporeOutputs.length === 1);

  // Fee accounting from the committed transaction
  let inputsCap = 0n;
  for (const input of raw.inputs) {
    const prev = await rpc("get_transaction", [input.previous_output.tx_hash]);
    inputsCap += BigInt(prev.transaction.outputs[Number(input.previous_output.index)].capacity);
  }
  const outputsCap = raw.outputs.reduce((s: bigint, o: { capacity: string }) => s + BigInt(o.capacity), 0n);
  const fee = inputsCap - outputsCap;
  report.kv("Inputs capacity", ckb(inputsCap));
  report.kv("Outputs capacity", ckb(outputsCap));
  report.kv("Fee (in - out)", ckb(fee));
  report.expect("Fee matches record & is small", fee.toString() === transfer.fee && fee > 0n && fee < 100_000_000n);

  const current = await getLiveCell(transfer.txHash, transfer.outputIndex);
  if (current.status === "live") {
    report.expect("Transferred cell live", true, "owned by recipient");
  } else {
    const meltTx = melt ? await getTransactionStatus(melt.txHash) : undefined;
    const consumedByMelt = meltTx?.transaction.inputs.some(
      (i: { previous_output: { tx_hash: string; index: string } }) =>
        i.previous_output.tx_hash === transfer.txHash && Number(i.previous_output.index) === transfer.outputIndex
    );
    report.expect("Transferred cell consumed only by Step 04 melt", !!consumedByMelt, "lifecycle continued");
  }

  report.evidence.transfer = { record: transfer, status: tx.status, block: tx.blockNumber, inputsCap, outputsCap, fee, currentStatus: current.status };
  report.finish(FILES.transferLog);
}

main().catch(error => fail(report, FILES.transferLog, error));
