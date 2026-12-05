import { ccc } from "@ckb-ccc/core";
import assert from "node:assert/strict";
import { test } from "node:test";
import { DevnetSecp256k1Signer, RPC_URL } from "./devnet";

// Public dummy values for offline tests; no devnet account or RPC is used.
const secpInfo = {
  codeHash: "0x" + "11".repeat(32),
  hashType: "type",
  cellDeps: [{
    cellDep: {
      outPoint: { txHash: "0x" + "22".repeat(32), index: 0 },
      depType: "depGroup",
    },
  }],
} satisfies ccc.ScriptInfoLike;

function createSigner() {
  const client = new ccc.ClientPublicTestnet({
    url: RPC_URL,
    fallbacks: [],
    scripts: {
      [ccc.KnownScript.Secp256k1Blake160]: secpInfo,
      [ccc.KnownScript.NervosDao]: {
        codeHash: "0x" + "44".repeat(32),
        hashType: "type",
        cellDeps: [],
      },
    },
  });
  return new DevnetSecp256k1Signer(client, "0x" + "01".repeat(32));
}

function input(lock: ccc.ScriptLike, index = 0): ccc.CellInputLike {
  return {
    previousOutput: { txHash: "0x" + "33".repeat(32), index },
    cellOutput: { capacity: ccc.fixedPointFrom(1000), lock },
    outputData: "0x",
  };
}

test("discovers only the Secp256k1 address without ACP configuration", async () => {
  const signer = createSigner();
  const addresses = await signer.getAddressObjs();
  assert.equal(addresses.length, 1);
  assert.ok(addresses[0].script.eq(
    (await signer.getAddressObjSecp256k1()).script
  ));
});

test("ignores empty transactions and locks belonging to another signer", async () => {
  const signer = createSigner();
  const { script } = await signer.getAddressObjSecp256k1();
  const foreignLock = ccc.Script.from({ ...script, args: "0x" + "ff".repeat(20) });
  assert.deepEqual(await signer.getRelatedScripts({}), []);
  assert.deepEqual(await signer.getRelatedScripts({
    inputs: [input(foreignLock)],
  }), []);
});

test("prepares and signs one Secp256k1 group without ACP configuration", async () => {
  const signer = createSigner();
  const { script } = await signer.getAddressObjSecp256k1();
  const foreignLock = ccc.Script.from({ ...script, args: "0x" + "ff".repeat(20) });
  const tx = ccc.Transaction.from({
    inputs: [input(foreignLock), input(script, 1), input(script, 2)],
    outputs: [{ capacity: ccc.fixedPointFrom(200), lock: script }],
    outputsData: ["0x"],
  });

  const groups = await signer.getRelatedScripts(tx);
  assert.equal(groups.length, 1);
  assert.ok(groups[0].script.eq(script));

  await signer.prepareTransaction(tx);
  assert.deepEqual(tx.cellDeps, [ccc.CellDep.from(secpInfo.cellDeps[0].cellDep)]);
  assert.equal(tx.getWitnessArgs(1)?.lock, "0x" + "00".repeat(65));
  assert.equal(tx.witnesses[0], "0x");

  const info = await tx.getSignHashInfo(script, signer.client);
  assert.ok(info);
  assert.equal(info.position, 1);

  await signer.signOnlyTransaction(tx);
  const signature = tx.getWitnessArgs(1)?.lock;
  assert.ok(signature);
  assert.ok(ccc.verifyMessageSecp256k1(info.message, signature, signer.publicKey));
  assert.equal(tx.witnesses[0], "0x");
});

test("completes a Type ID transaction fee without ACP configuration", async () => {
  const signer = createSigner();
  const { script } = await signer.getAddressObjSecp256k1();
  const firstInput = input(script);
  const type = ccc.Script.from({
    codeHash: "0x" + "545950455f4944".padStart(64, "0"),
    hashType: "type",
    args: ccc.hashTypeId(firstInput, 0),
  });
  const tx = ccc.Transaction.from({
    inputs: [firstInput],
    outputs: [{ capacity: ccc.fixedPointFrom(200), lock: script, type }],
    outputsData: ["0x"],
  });

  await tx.completeFeeBy(signer, 1000, undefined, { shouldAddInputs: false });

  assert.equal(tx.outputs.length, 2);
  assert.equal(tx.outputs[0].type?.args, ccc.hashTypeId(tx.inputs[0], 0));
  assert.ok(tx.outputs[1].lock.eq(script));
  assert.equal(await tx.getFee(signer.client), tx.estimateFee(1000));
  await signer.signOnlyTransaction(tx);
  assert.equal(ccc.bytesFrom(tx.getWitnessArgs(0)!.lock!).length, 65);
});
