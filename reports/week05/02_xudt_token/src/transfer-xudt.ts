import { ccc } from "@ckb-ccc/core";
import assert from "node:assert/strict";
import fs from "node:fs";

import { connectDevnet, rpc } from "./devnet";

import {
    BASE_UNIT,
    TOKEN,
    encodeAmount,
    decodeAmount
} from "./token-config";

const MINT_RECORD = "data/mint-record.json";
const TRANSFER_RECORD = "data/transfer-record.json";

const ISSUER_ARGS = process.env.ISSUER_LOCK_ARGS;
assert.ok(ISSUER_ARGS, "Missing ISSUER_LOCK_ARGS");

const RECEIVER_ARGS = process.env.RECEIVER_LOCK_ARGS;
assert.ok(RECEIVER_ARGS, "Missing RECEIVER_LOCK_ARGS");
assert.match(RECEIVER_ARGS, /^0x[0-9a-fA-F]{40}$/);
assert.notEqual(ISSUER_ARGS.toLowerCase(), RECEIVER_ARGS.toLowerCase());

const RAW_SUPPLY = TOKEN.initialSupply * BASE_UNIT;
const TRANSFER_AMOUNT = 5000n * BASE_UNIT;
const CHANGE_AMOUNT = RAW_SUPPLY - TRANSFER_AMOUNT;

function parseScript(script: any) {
    return ccc.Script.from({
        codeHash: script.code_hash,
        hashType: script.hash_type,
        args: script.args
    });
}

async function main() {
    const mint = JSON.parse(
        fs.readFileSync(MINT_RECORD, "utf8")
    );

    const { client, signer } = await connectDevnet();

    const address = await signer.getRecommendedAddressObj();

    assert.equal(
        address.script.args,
        ISSUER_ARGS,
        "Expected Devnet Account #3"
    );

    const receiverLock = ccc.Script.from({
        codeHash: address.script.codeHash,
        hashType: address.script.hashType,
        args: RECEIVER_ARGS
    });

    const tokenType = ccc.Script.from({
        codeHash: mint.codeHash,
        hashType: mint.hashType,
        args: mint.args
    });

    assert.equal(tokenType.hash(), mint.typeHash);
    assert.equal(address.script.hash(), mint.ownerLockHash);
    assert.equal(BigInt(mint.amount), RAW_SUPPLY);

    console.log("=== CKBuilder - xUDT Token Transfer ===");
    console.log("Network: Local Devnet");
    console.log("Token: CKBE");
    console.log("Sender: Account #3");
    console.log("Receiver: Account #4");
    console.log("Token Type Hash:", tokenType.hash());

    let txHash: string;

    if (fs.existsSync(TRANSFER_RECORD)) {
        const record = JSON.parse(
            fs.readFileSync(TRANSFER_RECORD, "utf8")
        );

        assert.equal(record.typeHash, tokenType.hash());

        txHash = record.txHash;

        console.log("\nMode: Verification Only");
        console.log("Transaction Hash:", txHash);
    } else {
        const original = await rpc("get_live_cell", [
            {
                tx_hash: mint.txHash,
                index: "0x0"
            },
            true
        ]);

        assert.equal(original.status, "live");

        assert.equal(
            parseScript(original.cell.output.type).hash(),
            tokenType.hash()
        );

        assert.equal(
            parseScript(original.cell.output.lock).hash(),
            address.script.hash()
        );

        const available = decodeAmount(
            original.cell.data.content
        );

        assert.equal(available, RAW_SUPPLY);
        assert.ok(available >= TRANSFER_AMOUNT);

        console.log("\n=== Before Transfer ===");
        console.log("Input Token Cell: live");
        console.log("Available:", (available / BASE_UNIT).toString(), "CKBE");
        console.log("Transfer:", (TRANSFER_AMOUNT / BASE_UNIT).toString(), "CKBE");
        console.log("Token Change:", (CHANGE_AMOUNT / BASE_UNIT).toString(), "CKBE");

        const tx = ccc.Transaction.from({
            inputs: [{
                previousOutput: {
                    txHash: mint.txHash,
                    index: 0
                },
                since: 0
            }],
            outputs: [
                {
                    lock: receiverLock,
                    type: tokenType,
                    capacity: ccc.fixedPointFrom(200)
                },
                {
                    lock: address.script,
                    type: tokenType,
                    capacity: ccc.fixedPointFrom(200)
                }
            ],
            outputsData: [
                "0x" + encodeAmount(TRANSFER_AMOUNT).toString("hex"),
                "0x" + encodeAmount(CHANGE_AMOUNT).toString("hex")
            ]
        });

        const scripts = JSON.parse(
            fs.readFileSync("data/system-scripts.json", "utf8")
        );

        const info = ccc.ScriptInfo.from(
            scripts.devnet.xudt.script
        );

        assert.equal(info.codeHash, tokenType.codeHash);
        assert.equal(info.hashType, tokenType.hashType);
        assert.ok(info.cellDeps.length > 0);

        for (const { cellDep } of info.cellDeps) {
            tx.cellDeps.push(cellDep);
        }

        await tx.completeInputsByCapacity(signer);
        await tx.completeFeeBy(signer);

        const inputAmount =
            await tx.getInputsUdtBalance(client, tokenType);

        let outputAmount = 0n;

        for (let i = 0; i < tx.outputs.length; i++) {
            if (tx.outputs[i].type?.hash() === tokenType.hash()) {
                outputAmount += decodeAmount(tx.outputsData[i]);
            }
        }

        assert.equal(inputAmount, RAW_SUPPLY);
        assert.equal(outputAmount, inputAmount);

        console.log("\n=== Transaction Preparation ===");
        console.log("Inputs:", tx.inputs.length);
        console.log("Outputs:", tx.outputs.length);
        console.log("Input Token Amount:", inputAmount.toString());
        console.log("Output Token Amount:", outputAmount.toString());
        console.log("Token Conservation: PASS");

        txHash = await signer.sendTransaction(tx);

        fs.writeFileSync(
            TRANSFER_RECORD,
            JSON.stringify({
                txHash,
                mintTxHash: mint.txHash,
                typeHash: tokenType.hash(),
                receiverIndex: 0,
                issuerIndex: 1,
                transferred: TRANSFER_AMOUNT.toString(),
                change: CHANGE_AMOUNT.toString()
            }, null, 2)
        );

        console.log("\n=== Transaction Submitted ===");
        console.log("Transaction Hash:", txHash);
    }

    console.log("\n=== Waiting for Confirmation ===");

    let transaction: any;
    let confirmed = false;

    for (let attempt = 0; attempt < 60; attempt++) {
        transaction = await rpc(
            "get_transaction", [txHash]
        );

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

    assert.ok(confirmed, "Confirmation timeout");

    const cells = [
        {
            name: "Receiver - Account #4",
            index: 0,
            lock: receiverLock,
            expected: TRANSFER_AMOUNT
        },
        {
            name: "Issuer - Account #3",
            index: 1,
            lock: address.script,
            expected: CHANGE_AMOUNT
        }
    ];

    let total = 0n;

    console.log("\n=== On-chain Token Cells ===");

    for (const item of cells) {
        const live = await rpc("get_live_cell", [
            {
                tx_hash: txHash,
                index: "0x" + item.index.toString(16)
            },
            true
        ]);

        assert.equal(live.status, "live");

        const actualType =
            parseScript(live.cell.output.type);

        const actualLock =
            parseScript(live.cell.output.lock);

        const amount =
            decodeAmount(live.cell.data.content);

        assert.equal(actualType.hash(), tokenType.hash());
        assert.equal(actualLock.hash(), item.lock.hash());
        assert.equal(amount, item.expected);

        assert.equal(
            BigInt(live.cell.output.capacity),
            20000000000n
        );

        total += amount;

        console.log("\nAccount:", item.name);
        console.log("Output Index:", item.index);
        console.log("Cell Status:", live.status);
        console.log("Capacity: 200 CKB");
        console.log("Token Amount:", (amount / BASE_UNIT).toString(), "CKBE");
        console.log("Ownership Verification: PASS");
        console.log("Type Script Preserved: PASS");
    }

    const old = await rpc("get_live_cell", [
        {
            tx_hash: mint.txHash,
            index: "0x0"
        },
        true
    ]);

    assert.notEqual(old.status, "live");

    assert.ok(
        transaction.transaction.inputs.some(
            (input: any) =>
                input.previous_output.tx_hash === mint.txHash &&
                BigInt(input.previous_output.index) === 0n
        ),
        "Original mint Cell was not consumed by transfer"
    );

    assert.equal(total, RAW_SUPPLY);

    console.log("\n=== Supply Verification ===");
    console.log("Before:", (RAW_SUPPLY / BASE_UNIT).toString(), "CKBE");
    console.log("After:", (total / BASE_UNIT).toString(), "CKBE");
    console.log("Token Difference: 0 CKBE");

    console.log("\n=== Final Verification ===");
    console.log("Transaction Committed: PASS");
    console.log("Original Token Cell Consumed: PASS");
    console.log("Receiver Balance: PASS");
    console.log("Issuer Change Balance: PASS");
    console.log("Type Script Verification: PASS");
    console.log("Token Conservation: PASS");
    console.log("Token Transfer: SUCCESS");
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
