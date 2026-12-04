import { ccc } from "@ckb-ccc/core";
import assert from "node:assert/strict";
import fs from "node:fs";

import { rpc, RPC_URL } from "./devnet";

import {
    TOKEN,
    BASE_UNIT,
    decodeAmount,
    encodeAmount,
    buildXudtArgs
} from "./token-config";

function parseScript(script: any) {
    return ccc.Script.from({
        codeHash: script.code_hash,
        hashType: script.hash_type,
        args: script.args
    });
}

async function main() {
    const mint = JSON.parse(
        fs.readFileSync("data/mint-record.json", "utf8")
    );

    const transfer = JSON.parse(
        fs.readFileSync("data/transfer-record.json", "utf8")
    );

    const scripts = JSON.parse(
        fs.readFileSync("data/system-scripts.json", "utf8")
    );

    const tokenType = ccc.Script.from({
        codeHash: mint.codeHash,
        hashType: mint.hashType,
        args: mint.args
    });

    const initialSupply = TOKEN.initialSupply * BASE_UNIT;

    console.log("=== CKBuilder - xUDT Final Verification ===");

    const chain = await rpc("get_blockchain_info", []);

    assert.equal(chain.chain, TOKEN.network);

    console.log("Network: Local Devnet");
    console.log("RPC:", RPC_URL);
    console.log("Chain:", chain.chain);
    console.log("Token:", TOKEN.name);
    console.log("Symbol:", TOKEN.symbol);
    console.log("Standard:", TOKEN.standard);
    console.log("Decimals:", TOKEN.decimals);

    console.log("\n=== Token Configuration ===");

    const info = ccc.ScriptInfo.from(
        scripts.devnet.xudt.script
    );

    assert.equal(info.codeHash, tokenType.codeHash);
    assert.equal(info.hashType, tokenType.hashType);
    assert.equal(tokenType.hash(), mint.typeHash);
    assert.equal(tokenType.hash(), transfer.typeHash);
    assert.equal(transfer.mintTxHash, mint.txHash);

    assert.equal(
        tokenType.args,
        buildXudtArgs(mint.ownerLockHash)
    );

    assert.equal(tokenType.args.slice(66), "00000000");
    assert.equal(BigInt(mint.amount), initialSupply);

    console.log("Type Hash:", tokenType.hash());
    console.log("Type Args Size:", (tokenType.args.length - 2) / 2, "bytes");
    console.log("Extension Flags: 0x00000000");
    console.log("Token Configuration: PASS");

    console.log("\n=== Transaction Verification ===");

    const mintTx = await rpc(
        "get_transaction", [mint.txHash]
    );

    const transferTx = await rpc(
        "get_transaction", [transfer.txHash]
    );

    assert.equal(mintTx.tx_status.status, "committed");
    assert.equal(transferTx.tx_status.status, "committed");

    const mintedOutput =
        mintTx.transaction.outputs[mint.outputIndex];

    assert.equal(
        parseScript(mintedOutput.type).hash(),
        tokenType.hash()
    );

    assert.equal(
        parseScript(mintedOutput.lock).hash(),
        mint.ownerLockHash
    );

    assert.equal(
        decodeAmount(
            mintTx.transaction.outputs_data[mint.outputIndex]
        ),
        initialSupply
    );

    console.log("Mint TX:", mint.txHash);
    console.log("Mint Status: committed");
    console.log("Transfer TX:", transfer.txHash);
    console.log("Transfer Status: committed");

    const consumed = transferTx.transaction.inputs.some(
        (input: any) =>
            input.previous_output.tx_hash === mint.txHash &&
            BigInt(input.previous_output.index) ===
                BigInt(mint.outputIndex)
    );

    assert.ok(consumed);

    const oldCell = await rpc("get_live_cell", [
        {
            tx_hash: mint.txHash,
            index: "0x" + BigInt(mint.outputIndex).toString(16)
        },
        true
    ]);

    assert.notEqual(oldCell.status, "live");

    console.log("Original Mint Cell: CONSUMED");

    console.log("\n=== Current Token Cells ===");

    const receiverCell = await rpc("get_live_cell", [
        {
            tx_hash: transfer.txHash,
            index: "0x" + BigInt(transfer.receiverIndex).toString(16)
        },
        true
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

    const receiverType = parseScript(
        receiverCell.cell.output.type
    );

    const issuerType = parseScript(
        issuerCell.cell.output.type
    );

    assert.equal(receiverType.hash(), tokenType.hash());
    assert.equal(issuerType.hash(), tokenType.hash());

    const receiverLock = parseScript(
        receiverCell.cell.output.lock
    );

    const issuerLock = parseScript(
        issuerCell.cell.output.lock
    );

    assert.equal(issuerLock.hash(), mint.ownerLockHash);
    assert.notEqual(receiverLock.hash(), mint.ownerLockHash);

    const receiverAmount = decodeAmount(
        receiverCell.cell.data.content
    );

    const issuerAmount = decodeAmount(
        issuerCell.cell.data.content
    );

    assert.equal(
        receiverAmount,
        TOKEN.transferAmount * BASE_UNIT
    );

    assert.equal(
        issuerAmount,
        initialSupply - receiverAmount
    );

    const expectedCapacity =
        TOKEN.cellCapacity * 100000000n;

    assert.equal(
        BigInt(receiverCell.cell.output.capacity),
        expectedCapacity
    );

    assert.equal(
        BigInt(issuerCell.cell.output.capacity),
        expectedCapacity
    );

    console.log("Account #3 - Issuer");
    console.log("  Cell Status: live");
    console.log("  Capacity:", TOKEN.cellCapacity.toString(), "CKB");
    console.log("  Balance:", (issuerAmount / BASE_UNIT).toString(), TOKEN.symbol);

    console.log("Account #4 - Receiver");
    console.log("  Cell Status: live");
    console.log("  Capacity:", TOKEN.cellCapacity.toString(), "CKB");
    console.log("  Balance:", (receiverAmount / BASE_UNIT).toString(), TOKEN.symbol);

    console.log("\n=== On-chain Supply Verification ===");

    let cursor: string | undefined;
    let totalSupply = 0n;
    let cellCount = 0;

    while (true) {
        const params: any[] = [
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
            "0x64"
        ];

        if (cursor) {
            params.push(cursor);
        }

        const page = await rpc("get_cells", params);

        if (page.objects.length === 0) {
            break;
        }

        for (const cell of page.objects) {
            assert.equal(
                parseScript(cell.output.type).hash(),
                tokenType.hash()
            );

            totalSupply += decodeAmount(cell.output_data);
            cellCount++;
        }

        if (page.objects.length < 100) {
            break;
        }

        assert.notEqual(page.last_cursor, cursor);
        cursor = page.last_cursor;
    }

    assert.equal(cellCount, 2);
    assert.equal(totalSupply, initialSupply);
    assert.equal(totalSupply, receiverAmount + issuerAmount);

    console.log("Live Token Cells:", cellCount);
    console.log("Initial Supply:", (initialSupply / BASE_UNIT).toString(), TOKEN.symbol);
    console.log("Current Supply:", (totalSupply / BASE_UNIT).toString(), TOKEN.symbol);
    console.log("Supply Difference:", ((totalSupply - initialSupply) / BASE_UNIT).toString(), TOKEN.symbol);

    console.log("\n=== Data Encoding Verification ===");

    for (const amount of [
        initialSupply,
        issuerAmount,
        receiverAmount
    ]) {
        const encoded = encodeAmount(amount);

        assert.equal(encoded.length, 16);
        assert.equal(decodeAmount(encoded), amount);
    }

    console.log("Encoding: uint128 Little Endian");
    console.log("Data Size: 16 bytes");
    console.log("Encoding Round Trip: PASS");

    console.log("\n=== Final Verification ===");
    console.log("Network Configuration: PASS");
    console.log("Token Type Script: PASS");
    console.log("Mint Transaction: PASS");
    console.log("Transfer Transaction: PASS");
    console.log("Original Cell Consumed: PASS");
    console.log("Live Token Cells: PASS");
    console.log("Issuer Ownership: PASS");
    console.log("Receiver Ownership Separation: PASS");
    console.log("Cell Capacity: PASS");
    console.log("Token Supply Conservation: PASS");
    console.log("Data Encoding: PASS");
    console.log("Broadcasted Transactions: 0");
    console.log("Final On-chain Verification: SUCCESS");

    fs.writeFileSync(
        "data/final-verification.json",
        JSON.stringify({
            network: chain.chain,
            token: TOKEN.symbol,
            standard: TOKEN.standard,
            decimals: TOKEN.decimals,
            typeHash: tokenType.hash(),
            mintTxHash: mint.txHash,
            transferTxHash: transfer.txHash,
            initialSupply: TOKEN.initialSupply.toString(),
            currentSupply: (totalSupply / BASE_UNIT).toString(),
            issuerBalance: (issuerAmount / BASE_UNIT).toString(),
            receiverBalance: (receiverAmount / BASE_UNIT).toString(),
            liveTokenCells: cellCount,
            result: "SUCCESS"
        }, null, 2)
    );
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
