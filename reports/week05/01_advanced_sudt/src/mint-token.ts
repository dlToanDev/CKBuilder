import { ccc } from "@ckb-ccc/core";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
    connectDevnet,
    rpc,
    RPC_URL
} from "./devnet";

import {
    TOKEN_CONFIG,
    TOKEN_UNIT,
    INITIAL_SUPPLY,
    encodeAmount,
    decodeAmount
} from "./token-config";

const RECORD_PATH = "data/mint-record.json";

const ISSUER_ARGS =
    "0x758d311c8483e0602dfad7b69d9053e3f917457d";

async function main() {
    console.log("=== CKBuilder - sUDT Token Minting ===");

    const { client, signer } = await connectDevnet();
    const address = await signer.getRecommendedAddressObj();

    assert.equal(
        address.script.args,
        ISSUER_ARGS,
        "Expected Devnet Account #1"
    );

    console.log("\n=== Issuer Configuration ===");
    console.log("Network: Local Devnet");
    console.log("RPC:", RPC_URL);
    console.log("Account: #1");
    console.log("Address:", address.toString());

    console.log(
        "CKB Balance:",
        ccc.fixedPointToString(await signer.getBalance())
    );

    const info = await client.getKnownScript(
        ccc.KnownScript.SUdt
    );

    const ownerLockHash = address.script.hash();

    const tokenType = ccc.Script.from({
        codeHash: info.codeHash,
        hashType: info.hashType,
        args: ownerLockHash
    });

    console.log("\n=== sUDT Script Configuration ===");
    console.log("Code Hash:", tokenType.codeHash);
    console.log("Hash Type:", tokenType.hashType);
    console.log("Owner Lock Hash:", ownerLockHash);
    console.log("Token Type Hash:", tokenType.hash());
    console.log("Cell Dependencies:", info.cellDeps.length);

    assert.equal(tokenType.hashType, "type");
    assert.ok(info.cellDeps.length > 0);

    let matchingContract = false;

    for (const { cellDep } of info.cellDeps) {
        const cell = await rpc("get_live_cell", [
            {
                tx_hash: cellDep.outPoint.txHash,
                index: "0x" +
                    BigInt(cellDep.outPoint.index).toString(16)
            },
            true
        ]);

        assert.equal(
            cell.status,
            "live",
            "sUDT dependency is not live"
        );

        const type = cell.cell.output.type;

        if (type) {
            const script = ccc.Script.from({
                codeHash: type.code_hash,
                hashType: type.hash_type,
                args: type.args
            });

            if (script.hash() === info.codeHash) {
                matchingContract = true;
            }
        }
    }

    assert.ok(
        matchingContract,
        "Live sUDT contract does not match configuration"
    );

    console.log("Contract Verification: PASS");

    const expectedData = encodeAmount(INITIAL_SUPPLY);

    let txHash: string;

    if (fs.existsSync(RECORD_PATH)) {
        const record = JSON.parse(
            fs.readFileSync(RECORD_PATH, "utf8")
        );

        assert.equal(record.typeHash, tokenType.hash());
        assert.equal(record.amount, INITIAL_SUPPLY.toString());

        txHash = record.txHash;

        console.log("\n=== Existing Mint Transaction ===");
        console.log("Transaction Hash:", txHash);
        console.log("Mode: Verification Only");
    } else {
        console.log("\n=== Existing Token Supply Check ===");

        const existing = await rpc("get_cells", [
            {
                script: {
                    code_hash: tokenType.codeHash,
                    hash_type: tokenType.hashType,
                    args: tokenType.args
                },
                script_type: "type",
                script_search_mode: "exact"
            },
            "asc",
            "0x1"
        ]);

        assert.equal(
            existing.objects.length,
            0,
            "This sUDT already has live token Cells"
        );

        console.log("Existing Token Cells: 0");

        const tx = ccc.Transaction.from({
            outputs: [{
                lock: address.script,
                type: tokenType,
                capacity: ccc.fixedPointFrom(200)
            }],
            outputsData: [expectedData]
        });

        await tx.addCellDepsOfKnownScripts(
            client,
            ccc.KnownScript.SUdt
        );

        await tx.completeInputsByCapacity(signer);
        await tx.completeFeeBy(signer);

        let ownerInputFound = false;

        for (const input of tx.inputs) {
            const cell = await input.getCell(client);

            if (cell.cellOutput.lock.hash() === ownerLockHash) {
                ownerInputFound = true;
            }
        }

        assert.ok(
            ownerInputFound,
            "Missing issuer authorization input"
        );

        console.log("\n=== Mint Transaction ===");
        console.log("Token:", TOKEN_CONFIG.symbol);
        console.log("Mint Amount: 10000 CKBA");
        console.log("Raw Amount:", INITIAL_SUPPLY.toString());
        console.log("Token Data:", expectedData);
        console.log("Inputs:", tx.inputs.length);
        console.log("Outputs:", tx.outputs.length);
        console.log("Owner Authorization: PASS");

        txHash = await signer.sendTransaction(tx);

        fs.mkdirSync("data", { recursive: true });

        fs.writeFileSync(
            RECORD_PATH,
            JSON.stringify({
                txHash,
                outputIndex: 0,
                typeHash: tokenType.hash(),
                codeHash: tokenType.codeHash,
                hashType: tokenType.hashType,
                args: tokenType.args,
                amount: INITIAL_SUPPLY.toString(),
                data: expectedData
            }, null, 2)
        );

        console.log("\n=== Transaction Submitted ===");
        console.log("Transaction Hash:", txHash);
    }

    console.log("\n=== Waiting for Confirmation ===");

    let confirmed = false;

    for (let attempt = 0; attempt < 60; attempt++) {
        const result = await rpc(
            "get_transaction", [txHash]
        );

        const status =
            result?.tx_status?.status ?? "unknown";

        console.log("Transaction Status:", status);

        if (status === "committed") {
            confirmed = true;
            break;
        }

        if (status === "rejected") {
            throw new Error(
                JSON.stringify(result.tx_status)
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

    const output = liveCell.cell.output;

    const actualType = ccc.Script.from({
        codeHash: output.type.code_hash,
        hashType: output.type.hash_type,
        args: output.type.args
    });

    const actualLock = ccc.Script.from({
        codeHash: output.lock.code_hash,
        hashType: output.lock.hash_type,
        args: output.lock.args
    });

    const amount = decodeAmount(
        liveCell.cell.data.content
    );

    assert.equal(actualType.hash(), tokenType.hash());
    assert.equal(actualLock.hash(), ownerLockHash);
    assert.equal(amount, INITIAL_SUPPLY);
    assert.equal(BigInt(output.capacity), 20000000000n);

    console.log("\n=== On-chain Token Cell ===");
    console.log("Transaction Hash:", txHash);
    console.log("Output Index: 0");
    console.log("Cell Status:", liveCell.status);
    console.log("Capacity: 200 CKB");
    console.log("Token Type Hash:", actualType.hash());
    console.log("Token Data:", liveCell.cell.data.content);
    console.log("Raw Amount:", amount.toString());
    console.log("Token Amount:", (amount / TOKEN_UNIT).toString(), "CKBA");

    console.log("\n=== Final Verification ===");
    console.log("Transaction Committed: PASS");
    console.log("Live Token Cell: PASS");
    console.log("Type Script Verification: PASS");
    console.log("Issuer Ownership: PASS");
    console.log("Cell Capacity Verification: PASS");
    console.log("Mint Amount Verification: PASS");
    console.log("Token Minting: SUCCESS");
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
