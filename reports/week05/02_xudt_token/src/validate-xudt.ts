import { ccc } from "@ckb-ccc/core";
import assert from "node:assert/strict";
import fs from "node:fs";

import { connectDevnet, rpc } from "./devnet";

import {
    BASE_UNIT,
    encodeAmount,
    decodeAmount
} from "./token-config";



function toHex(value: any) {
    return "0x" + BigInt(value).toString(16);
}

function scriptJson(script: any) {
    return {
        code_hash: script.codeHash,
        hash_type: script.hashType,
        args: script.args
    };
}

function toRpcTransaction(tx: any) {
    return {
        version: toHex(tx.version),
        cell_deps: tx.cellDeps.map((dep: any) => ({
            out_point: {
                tx_hash: dep.outPoint.txHash,
                index: toHex(dep.outPoint.index)
            },
            dep_type: dep.depType === "depGroup"
                ? "dep_group"
                : dep.depType
        })),
        header_deps: tx.headerDeps,
        inputs: tx.inputs.map((input: any) => ({
            previous_output: {
                tx_hash: input.previousOutput.txHash,
                index: toHex(input.previousOutput.index)
            },
            since: toHex(input.since)
        })),
        outputs: tx.outputs.map((output: any) => ({
            capacity: toHex(output.capacity),
            lock: scriptJson(output.lock),
            type: output.type
                ? scriptJson(output.type)
                : null
        })),
        outputs_data: tx.outputsData,
        witnesses: tx.witnesses
    };
}

async function main() {
    const mint = JSON.parse(
        fs.readFileSync("data/mint-record.json", "utf8")
    );

    const transfer = JSON.parse(
        fs.readFileSync("data/transfer-record.json", "utf8")
    );

    const { client, signer } = await connectDevnet();
    const address = await signer.getRecommendedAddressObj();

    

    const tokenType = ccc.Script.from({
        codeHash: mint.codeHash,
        hashType: mint.hashType,
        args: mint.args
    });

    assert.equal(tokenType.hash(), mint.typeHash);
    assert.equal(tokenType.args.slice(0, 66), mint.ownerLockHash);
    assert.equal(tokenType.args.slice(66), "00000000");
    assert.notEqual(address.script.hash(), mint.ownerLockHash);

    const receiverOutPoint = {
        tx_hash: transfer.txHash,
        index: "0x" + BigInt(transfer.receiverIndex).toString(16)
    };

    const original = await rpc("get_live_cell", [
        receiverOutPoint, true
    ]);

    assert.equal(original.status, "live");

    const receiverLock = original.cell.output.lock;

    assert.equal(
        address.script.hash(),
        ccc.Script.from({
            codeHash: receiverLock.code_hash,
            hashType: receiverLock.hash_type,
            args: receiverLock.args
        }).hash(),
        "Expected receiver Account #4"
    );

    const available = decodeAmount(
        original.cell.data.content
    );

    assert.equal(available, 5000n * BASE_UNIT);

    console.log("=== CKBuilder - xUDT Validation ===");
    console.log("Network: Local Devnet");
    console.log("Signer: Account #4");
    console.log("Owner Mode: DISABLED");
    console.log("Extension Mode: DISABLED");
    console.log("Available Token:", (available / BASE_UNIT).toString(), "CKBE");
    console.log("Execution Mode: estimate_cycles");
    console.log("Broadcast: DISABLED");

    async function verifyCase(
        name: string,
        amount: bigint,
        expectedSuccess: boolean
    ) {
        console.log(`\n=== ${name} ===`);

        const tx = ccc.Transaction.from({
            inputs: [{
                previousOutput: {
                    txHash: transfer.txHash,
                    index: transfer.receiverIndex
                },
                since: 0
            }],
            outputs: [{
                lock: address.script,
                type: tokenType,
                capacity: ccc.fixedPointFrom(200)
            }],
            outputsData: ["0x" + encodeAmount(amount).toString("hex")]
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

        // Ensure that no issuer authorization input exists.
        for (const input of tx.inputs) {
            const cell = await input.getCell(client);

            assert.notEqual(
                cell.cellOutput.lock.hash(),
                mint.ownerLockHash,
                "Unexpected issuer authorization"
            );
        }

        const inputAmount =
            await tx.getInputsUdtBalance(client, tokenType);

        let outputAmount = 0n;

        for (let i = 0; i < tx.outputs.length; i++) {
            if (tx.outputs[i].type?.hash() === tokenType.hash()) {
                outputAmount += decodeAmount(tx.outputsData[i]);
            }
        }

        assert.equal(inputAmount, available);
        assert.equal(outputAmount, amount);

        const signed = await signer.signTransaction(tx);
        const rpcTx = toRpcTransaction(signed);

        console.log("Input:", (inputAmount / BASE_UNIT).toString(), "CKBE");
        console.log("Output:", (outputAmount / BASE_UNIT).toString(), "CKBE");
        console.log("Owner Authorization: ABSENT");
        console.log(
            "Expected:",
            expectedSuccess ? "ACCEPTED" : "REJECTED"
        );

        let result: any;
        let rejection: string | undefined;

        try {
            result = await rpc("estimate_cycles", [rpcTx]);
        } catch (error) {
            rejection = String(error);
        }

        if (rejection) {
            console.log("RPC Error:", rejection);
            console.log("Script Validation: REJECTED");

            assert.equal(
                expectedSuccess,
                false,
                "Valid transaction unexpectedly rejected"
            );

            assert.match(
                rejection,
                /ValidationFailure/i,
                "Expected a script validation failure"
            );

            assert.ok(
                rejection.includes("Inputs[0].Type") ||
                rejection.includes("Outputs[0].Type"),
                "Expected rejection by the token Type Script"
            );
        } else {
            console.log(
                "Cycles:",
                BigInt(result.cycles).toString()
            );

            console.log("Script Validation: ACCEPTED");

            assert.equal(
                expectedSuccess,
                true,
                "Invalid transaction unexpectedly accepted"
            );
        }

        console.log("Test Result: PASS");
    }

    await verifyCase(
        "TEST 01 - Valid Transfer",
        5000n * BASE_UNIT,
        true
    );

    await verifyCase(
        "TEST 02 - Valid Burn",
        4000n * BASE_UNIT,
        true
    );

    await verifyCase(
        "TEST 03 - Excessive Transfer",
        6000n * BASE_UNIT,
        false
    );

    await verifyCase(
        "TEST 04 - Unauthorized Mint",
        20000n * BASE_UNIT,
        false
    );

    console.log("\n=== Cell Safety Verification ===");

    const receiverCell = await rpc("get_live_cell", [
        receiverOutPoint, true
    ]);

    const issuerCell = await rpc("get_live_cell", [
        {
            tx_hash: transfer.txHash,
            index: "0x" + BigInt(transfer.issuerIndex).toString(16)
        },
        true
    ]);

    assert.equal(receiverCell.status, "live");
    assert.equal(issuerCell.status, "live");

    const receiverAmount =
        decodeAmount(receiverCell.cell.data.content);

    const issuerAmount =
        decodeAmount(issuerCell.cell.data.content);

    assert.equal(receiverAmount, 5000n * BASE_UNIT);
    assert.equal(issuerAmount, 15000n * BASE_UNIT);

    console.log("Receiver Cell: live");
    console.log("Receiver Balance: 5000 CKBE");
    console.log("Issuer Cell: live");
    console.log("Issuer Balance: 15000 CKBE");

    console.log("\n=== Final Verification ===");
    console.log("Valid Transfer: PASS");
    console.log("Valid Burn: PASS");
    console.log("Excessive Transfer Rejection: PASS");
    console.log("Unauthorized Mint Rejection: PASS");
    console.log("Original Cells Preserved: PASS");
    console.log("Tests: 4/4 PASS");
    console.log("Broadcasted Transactions: 0");
    console.log("Validation Result: SUCCESS");
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
