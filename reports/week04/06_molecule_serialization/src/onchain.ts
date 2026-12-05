import { ccc, bytesFrom } from "@ckb-ccc/core";
import assert from "node:assert/strict";
import fs from "node:fs";

import { connectDevnet, rpc, RPC_URL } from "./devnet";
import { BuilderProfile, sampleProfile } from "./schema";
import { validateProfile } from "./validate";

async function main() {
    const recordPath = "data/profile-cell.json";
    const binary = fs.readFileSync("build/profile.bin");
    const expectedHex = ccc.hexFrom(binary);

    validateProfile(binary);

    const { signer } = await connectDevnet();
    const address = await signer.getRecommendedAddressObj();

    console.log("\n=== CKBuilder - Molecule On-chain Verification ===");
    console.log("Network: Local Devnet");
    console.log("RPC:", RPC_URL);
    console.log("Address:", address.toString());

    console.log(
        "Balance:",
        ccc.fixedPointToString(await signer.getBalance()),
        "CKB"
    );

    let txHash: string;

    if (fs.existsSync(recordPath)) {
        const record = JSON.parse(
            fs.readFileSync(recordPath, "utf8")
        );

        assert.equal(record.data, expectedHex);

        txHash = record.txHash;

        console.log("\n=== Existing Transaction ===");
        console.log("Transaction Hash:", txHash);
        console.log("Mode: Verification Only");
    } else {
        const tx = ccc.Transaction.from({
            outputs: [{
                lock: address.script,
                capacity: ccc.fixedPointFrom(200)
            }],
            outputsData: [expectedHex]
        });

        await tx.completeInputsByCapacity(signer);
        await tx.completeFeeBy(signer);

        console.log("\n=== Transaction Preparation ===");
        console.log("Inputs:", tx.inputs.length);
        console.log("Outputs:", tx.outputs.length);
        console.log("Cell Capacity: 200 CKB");
        console.log("Molecule Data Size:", binary.length, "bytes");
        console.log("Data:", expectedHex);

        assert.ok(tx.inputs.length > 0);

        txHash = await signer.sendTransaction(tx);

        console.log("\n=== Transaction Submitted ===");
        console.log("Transaction Hash:", txHash);

        fs.mkdirSync("data", { recursive: true });

        fs.writeFileSync(
            recordPath,
            JSON.stringify({
                txHash,
                outputIndex: 0,
                capacity: "200",
                data: expectedHex
            }, null, 2)
        );
    }

    console.log("\n=== Waiting for Confirmation ===");

    let transaction: any;
    let confirmed = false;

    for (let attempt = 0; attempt < 60; attempt++) {
        transaction = await rpc("get_transaction", [txHash]);

        const status =
            transaction?.tx_status?.status ?? "unknown";

        console.log("Transaction Status:", status);

        if (status === "committed") {
            confirmed = true;
            break;
        }

        if (status === "rejected") {
            throw new Error(
                JSON.stringify(transaction.tx_status)
            );
        }

        await new Promise(resolve =>
            setTimeout(resolve, 2000)
        );
    }

    assert.ok(confirmed, "Transaction confirmation timeout");

    const liveCell = await rpc("get_live_cell", [
        {
            tx_hash: txHash,
            index: "0x0"
        },
        true
    ]);

    assert.equal(liveCell.status, "live");

    const capacity = BigInt(
        liveCell.cell.output.capacity
    );

    assert.equal(capacity, 20000000000n);

    const onchainHex = liveCell.cell.data.content;

    const onchainBinary = Buffer.from(
        bytesFrom(onchainHex)
    );

    assert.deepEqual(onchainBinary, binary);

    console.log("\n=== On-chain Cell Inspection ===");
    console.log("Transaction Hash:", txHash);
    console.log("Block Hash:", transaction.tx_status.block_hash);
    console.log("Output Index: 0");
    console.log("Cell Status:", liveCell.status);

    console.log(
        "Capacity:",
        ccc.fixedPointToString(capacity),
        "CKB"
    );

    console.log("On-chain Data:", onchainHex);
    console.log("On-chain Data Size:", onchainBinary.length, "bytes");

    const decoded = validateProfile(onchainBinary);

    const name = Buffer.from(
        bytesFrom(decoded.name)
    ).toString("utf8");

    assert.equal(BigInt(decoded.id), sampleProfile.id);
    assert.equal(BigInt(decoded.score), sampleProfile.score);
    assert.equal(name, sampleProfile.name.toString("utf8"));
    assert.equal(BigInt(decoded.active), sampleProfile.active);

    console.log("\n=== Decoded On-chain Profile ===");
    console.log("ID:", decoded.id.toString());
    console.log("Score:", decoded.score.toString());
    console.log("Name:", name);
    console.log("Active:", decoded.active.toString());

    const reencoded = Buffer.from(
        BuilderProfile.encode(decoded)
    );

    assert.deepEqual(reencoded, onchainBinary);

    console.log("\n=== Final Verification ===");
    console.log("Transaction Committed: PASS");
    console.log("Live Cell Verification: PASS");
    console.log("Cell Capacity Verification: PASS");
    console.log("Binary Equality: PASS");
    console.log("Molecule Validation: PASS");
    console.log("Decoded Fields: 4/4 PASS");
    console.log("Round-trip Verification: PASS");
    console.log("On-chain Verification: SUCCESS");
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
