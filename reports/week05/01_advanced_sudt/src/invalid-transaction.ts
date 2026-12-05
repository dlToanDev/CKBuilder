import { ccc } from "@ckb-ccc/core";
import assert from "node:assert/strict";
import fs from "node:fs";

import { connectDevnet, rpc } from "./devnet";

import {
    TOKEN_UNIT,
    encodeAmount,
    decodeAmount
} from "./token-config";

const RECEIVER_ARGS =
    "0x9d1edebedf8f026c0d597c4c5cd3f45dec1f7557";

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

    assert.equal(
        address.script.args,
        RECEIVER_ARGS,
        "Expected Devnet Account #2"
    );

    const tokenType = ccc.Script.from({
        codeHash: mint.codeHash,
        hashType: mint.hashType,
        args: mint.args
    });

    assert.equal(tokenType.hash(), mint.typeHash);
    assert.notEqual(address.script.hash(), tokenType.args);

    const receiverOutPoint = {
        tx_hash: transfer.txHash,
        index: "0x0"
    };

    const original = await rpc("get_live_cell", [
        receiverOutPoint, true
    ]);

    assert.equal(original.status, "live");

    const available = decodeAmount(
        original.cell.data.content
    );

    assert.equal(available, 2500n * TOKEN_UNIT);

    console.log("=== CKBuilder - sUDT Validation ===");
    console.log("Network: Local Devnet");
    console.log("Signer: Account #2");
    console.log("Owner Mode: DISABLED");
    console.log("Available Token:", available / TOKEN_UNIT, "CKBA");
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
                    index: 0
                },
                since: 0
            }],
            outputs: [{
                lock: address.script,
                type: tokenType,
                capacity: ccc.fixedPointFrom(200)
            }],
            outputsData: [encodeAmount(amount)]
        });

        await tx.addCellDepsOfKnownScripts(
            client,
            ccc.KnownScript.SUdt
        );

        await tx.completeInputsByCapacity(signer);
        await tx.completeFeeBy(signer);

        // Ensure that no issuer authorization input exists.
        for (const input of tx.inputs) {
            const cell = await input.getCell(client);

            assert.notEqual(
                cell.cellOutput.lock.hash(),
                tokenType.args,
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

        console.log("Input:", (inputAmount / TOKEN_UNIT).toString(), "CKBA");
        console.log("Output:", (outputAmount / TOKEN_UNIT).toString(), "CKBA");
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
        2500n * TOKEN_UNIT,
        true
    );

    await verifyCase(
        "TEST 02 - Excessive Transfer",
        3000n * TOKEN_UNIT,
        false
    );

    await verifyCase(
        "TEST 03 - Unauthorized Mint",
        10000n * TOKEN_UNIT,
        false
    );

    console.log("\n=== Cell Safety Verification ===");

    const receiverCell = await rpc("get_live_cell", [
        receiverOutPoint, true
    ]);

    const issuerCell = await rpc("get_live_cell", [
        {
            tx_hash: transfer.txHash,
            index: "0x1"
        },
        true
    ]);

    assert.equal(receiverCell.status, "live");
    assert.equal(issuerCell.status, "live");

    const receiverAmount =
        decodeAmount(receiverCell.cell.data.content);

    const issuerAmount =
        decodeAmount(issuerCell.cell.data.content);

    assert.equal(receiverAmount, 2500n * TOKEN_UNIT);
    assert.equal(issuerAmount, 7500n * TOKEN_UNIT);

    console.log("Receiver Cell: live");
    console.log("Receiver Balance: 2500 CKBA");
    console.log("Issuer Cell: live");
    console.log("Issuer Balance: 7500 CKBA");

    console.log("\n=== Final Verification ===");
    console.log("Valid Transfer: PASS");
    console.log("Excessive Transfer Rejection: PASS");
    console.log("Unauthorized Mint Rejection: PASS");
    console.log("Original Cells Preserved: PASS");
    console.log("Tests: 3/3 PASS");
    console.log("Broadcasted Transactions: 0");
    console.log("Validation Result: SUCCESS");
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
