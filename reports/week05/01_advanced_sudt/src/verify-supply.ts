import { ccc } from "@ckb-ccc/core";
import assert from "node:assert/strict";
import fs from "node:fs";

import { rpc, RPC_URL } from "./devnet";

import {
    TOKEN_CONFIG,
    TOKEN_UNIT,
    INITIAL_SUPPLY,
    decodeAmount
} from "./token-config";

const ISSUER_ARGS =
    "0x758d311c8483e0602dfad7b69d9053e3f917457d";

const RECEIVER_ARGS =
    "0x9d1edebedf8f026c0d597c4c5cd3f45dec1f7557";

async function main() {
    const mint = JSON.parse(
        fs.readFileSync("data/mint-record.json", "utf8")
    );

    const transfer = JSON.parse(
        fs.readFileSync("data/transfer-record.json", "utf8")
    );

    const chain = await rpc("get_blockchain_info");

    assert.equal(chain.chain, "ckb_dev");

    const tokenType = ccc.Script.from({
        codeHash: mint.codeHash,
        hashType: mint.hashType,
        args: mint.args
    });

    assert.equal(tokenType.hash(), mint.typeHash);
    assert.equal(transfer.typeHash, mint.typeHash);

    console.log("=== CKBuilder - sUDT Supply Verification ===");
    console.log("Network:", chain.chain);
    console.log("RPC:", RPC_URL);
    console.log("Token:", TOKEN_CONFIG.symbol);
    console.log("Decimals:", TOKEN_CONFIG.decimals);
    console.log("Token Type Hash:", tokenType.hash());
    console.log("Owner Lock Hash:", tokenType.args);

    console.log("\n=== Transaction Verification ===");

    for (const [name, hash] of [
        ["Mint", mint.txHash],
        ["Transfer", transfer.txHash]
    ]) {
        const transaction = await rpc(
            "get_transaction", [hash]
        );

        assert.equal(
            transaction.tx_status.status,
            "committed"
        );

        console.log(`${name} Transaction: committed`);
    }

    console.log("\n=== Live Token Cell Discovery ===");

    const searchKey = {
        script: {
            code_hash: tokenType.codeHash,
            hash_type: tokenType.hashType,
            args: tokenType.args
        },
        script_type: "type",
        script_search_mode: "exact",
        with_data: true
    };

    let cursor: string | undefined;
    const cells: any[] = [];

    while (true) {
        const params = cursor
            ? [searchKey, "asc", "0x64", cursor]
            : [searchKey, "asc", "0x64"];

        const page = await rpc("get_cells", params);

        cells.push(...page.objects);

        if (page.objects.length < 100) break;

        assert.notEqual(page.last_cursor, cursor);

        cursor = page.last_cursor;
    }

    console.log("Total Live Token Cells:", cells.length);

    let total = 0n;
    let issuerBalance = 0n;
    let receiverBalance = 0n;
    let otherBalance = 0n;

    const seen = new Set<string>();
    const rows = [];

    for (const cell of cells) {
        const outpoint =
            `${cell.out_point.tx_hash}:${cell.out_point.index}`;

        assert.ok(!seen.has(outpoint));
        seen.add(outpoint);

        const live = await rpc("get_live_cell", [
            cell.out_point,
            true
        ]);

        assert.equal(live.status, "live");

        const output = live.cell.output;

        const actualType = ccc.Script.from({
            codeHash: output.type.code_hash,
            hashType: output.type.hash_type,
            args: output.type.args
        });

        const lock = ccc.Script.from({
            codeHash: output.lock.code_hash,
            hashType: output.lock.hash_type,
            args: output.lock.args
        });

        assert.equal(actualType.hash(), tokenType.hash());

        const amount = decodeAmount(
            live.cell.data.content
        );

        total += amount;

        let account = "Other";

        if (lock.hash() === tokenType.args) {
            assert.equal(lock.args, ISSUER_ARGS);
            account = "Account #1";
            issuerBalance += amount;
        } else if (
            lock.args === RECEIVER_ARGS &&
            lock.codeHash ===
                "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8" &&
            lock.hashType === "type"
        ) {
            account = "Account #2";
            receiverBalance += amount;
        } else {
            otherBalance += amount;
        }

        rows.push({
            Account: account,
            Output: BigInt(cell.out_point.index).toString(),
            Amount: ccc.fixedPointToString(
                amount, TOKEN_CONFIG.decimals
            ),
            Capacity: ccc.fixedPointToString(
                BigInt(output.capacity)
            ),
            Status: live.status
        });
    }

    console.table(rows);

    assert.equal(cells.length, 2);

    assert.equal(
        issuerBalance,
        7500n * TOKEN_UNIT
    );

    assert.equal(
        receiverBalance,
        2500n * TOKEN_UNIT
    );

    assert.equal(otherBalance, 0n);
    assert.equal(total, INITIAL_SUPPLY);

    console.log("\n=== Supply Reconciliation ===");

    console.log("Initial Supply:", INITIAL_SUPPLY / TOKEN_UNIT + " CKBA");
    console.log("Issuer Balance:", issuerBalance / TOKEN_UNIT + " CKBA");
    console.log("Receiver Balance:", receiverBalance / TOKEN_UNIT + " CKBA");
    console.log("Other Balance:", otherBalance / TOKEN_UNIT + " CKBA");
    console.log("Current Live Supply:", total / TOKEN_UNIT + " CKBA");
    console.log("Supply Difference:", (total - INITIAL_SUPPLY) / TOKEN_UNIT + " CKBA");

    console.log("\n=== Final Verification ===");
    console.log("Mint Transaction: PASS");
    console.log("Transfer Transaction: PASS");
    console.log("Live Token Cells: 2/2 PASS");
    console.log("Token Type Verification: PASS");
    console.log("Issuer Balance: PASS");
    console.log("Receiver Balance: PASS");
    console.log("Supply Conservation: PASS");
    console.log("Read-only Verification: PASS");
    console.log("Supply Verification: SUCCESS");

    fs.writeFileSync(
        "data/supply-report.json",
        JSON.stringify({
            network: chain.chain,
            symbol: TOKEN_CONFIG.symbol,
            typeHash: tokenType.hash(),
            liveCells: cells.length,
            initialSupply: INITIAL_SUPPLY.toString(),
            currentSupply: total.toString(),
            issuerBalance: issuerBalance.toString(),
            receiverBalance: receiverBalance.toString(),
            difference: (total - INITIAL_SUPPLY).toString()
        }, null, 2)
    );
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
