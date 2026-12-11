import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ccc } from "@ckb-ccc/core";
import type { SporeScriptInfoLike } from "@ckb-ccc/spore";

export const RPC_URL = process.env.CKB_RPC_URL ?? "http://127.0.0.1:8114";

// Genesis hashes of public networks. Scripts refuse to run against them.
const PUBLIC_GENESIS = new Map([
  ["0x92b197aa1fba0f63633922c61c92375c9c074a93e85963554f5499fe1450d0e5", "mainnet"],
  ["0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606", "testnet"],
]);

export const SYSTEM_SCRIPTS_PATH = new URL("../../data/system-scripts.json", import.meta.url);

type OffckbScripts = { devnet?: Record<string, { script?: ccc.ScriptInfoLike } | undefined> };

export function readSystemScripts(): OffckbScripts {
  return JSON.parse(fs.readFileSync(SYSTEM_SCRIPTS_PATH, "utf8"));
}

export function getDevnetScript(exported: OffckbScripts, name: string): ccc.ScriptInfoLike {
  const script = exported.devnet?.[name]?.script;

  if (!script || !script.cellDeps?.length) {
    throw new Error(
      `Missing Devnet ${name} script or cell dependency in data/system-scripts.json. ` +
      "Refresh it with: offckb system-scripts --output data/system-scripts.json"
    );
  }

  return script;
}

/**
 * Spore and Cluster contracts deployed by OffCKB on Devnet.
 * The SDK only ships Testnet/Mainnet deployments, so every Spore call
 * receives these script infos explicitly.
 * These v2 contracts reject Spore/Cluster transactions without a co-build
 * action witness (Cluster contract error code 8), so cobuild stays enabled.
 */
export function getDevnetSporeScripts(exported = readSystemScripts()): {
  spore: SporeScriptInfoLike;
  cluster: SporeScriptInfoLike;
} {
  return {
    spore: { ...getDevnetScript(exported, "spore"), cobuild: true },
    cluster: { ...getDevnetScript(exported, "spore_cluster"), cobuild: true },
  };
}

/**
 * Dedicated OffCKB Devnet development keys, read from
 * ~/.config/offckb/devnet-account-<n>.key (outside the repository) or from
 * CKB_DEVNET_KEY_<n>. Keys are never printed or written to records.
 */
export function loadDevnetKey(account: number): ccc.Hex {
  const fromEnv = process.env[`CKB_DEVNET_KEY_${account}`];
  const file = path.join(os.homedir(), ".config", "offckb", `devnet-account-${account}.key`);
  const raw = (fromEnv ?? (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "")).trim();

  if (!raw) {
    throw new Error(
      `Missing Devnet key for Account #${account}. Create ${file} (chmod 600) ` +
      `from 'offckb accounts --show-private-keys', or set CKB_DEVNET_KEY_${account}.`
    );
  }

  const key = raw.startsWith("0x") ? raw : `0x${raw}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error(`Devnet key for Account #${account} is not a 32-byte hex string`);
  }
  return key as ccc.Hex;
}

export class DevnetSecp256k1Signer extends ccc.SignerCkbPrivateKey {
  override async getAddressObjs() {
    return [await this.getAddressObjSecp256k1()];
  }

  // CCC also discovers ACP scripts during preparation and signing.
  // This devnet signer only manages the standard Secp256k1 lock.
  override async getRelatedScripts(
    txLike: ccc.TransactionLike
  ): Promise<{ script: ccc.Script; cellDeps: ccc.CellDepInfo[] }[]> {
    const tx = ccc.Transaction.from(txLike);
    const { script } = await this.getAddressObjSecp256k1();

    for (const input of tx.inputs) {
      const { cellOutput: { lock } } = await input.getCell(this.client);
      if (lock.eq(script)) {
        const { cellDeps } = await this.client.getKnownScript(ccc.KnownScript.Secp256k1Blake160);
        return [{ script, cellDeps }];
      }
    }

    return [];
  }
}

export async function rpc(method: string, params: unknown[] = []) {
  const response = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const data = await response.json();
  if (data.error) {
    throw new Error(JSON.stringify(data.error));
  }
  return data.result;
}

export type DevnetIdentity = {
  chain: string;
  genesisHash: string;
  tipNumber: bigint;
  epoch: string;
  nodeVersion: string;
};

/** Refuses anything other than a local ckb_dev chain. */
export async function assertLocalDevnet(): Promise<DevnetIdentity> {
  const url = new URL(RPC_URL);
  if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname)) {
    throw new Error(`Refusing non-local RPC ${RPC_URL}`);
  }

  const [info, genesisHash, tip, node] = await Promise.all([
    rpc("get_blockchain_info"),
    rpc("get_block_hash", ["0x0"]),
    rpc("get_tip_header"),
    rpc("local_node_info"),
  ]);

  if (info.chain !== "ckb_dev") {
    throw new Error(`Expected chain ckb_dev, got ${info.chain}`);
  }
  if (PUBLIC_GENESIS.has(genesisHash)) {
    throw new Error(`Refusing ${PUBLIC_GENESIS.get(genesisHash)} genesis ${genesisHash}`);
  }

  const epoch = ccc.Epoch.fromNum(BigInt(tip.epoch));
  return {
    chain: info.chain,
    genesisHash,
    tipNumber: BigInt(tip.number),
    epoch: `${epoch.integer} ${epoch.numerator}/${epoch.denominator}`,
    nodeVersion: node.version,
  };
}

export async function createDevnetClient() {
  const genesis = await rpc("get_block_by_number", ["0x0"]);

  const scriptHash = (type: { code_hash: string; hash_type: string; args: string }) =>
    ccc.Script.from({ codeHash: type.code_hash, hashType: type.hash_type as ccc.HashTypeLike, args: type.args }).hash();

  const secpType = genesis.transactions[0].outputs[1].type;
  const daoType = genesis.transactions[0].outputs[2].type;
  if (!secpType || !daoType) {
    throw new Error("Genesis system scripts not found");
  }

  const scripts = {
    // CCC checks NervosDao when computing input capacity, so it must be known.
    [ccc.KnownScript.NervosDao]: {
      codeHash: scriptHash(daoType),
      hashType: "type",
      cellDeps: [{ cellDep: { outPoint: { txHash: genesis.transactions[0].hash, index: 2 }, depType: "code" } }],
    },
    [ccc.KnownScript.TypeId]: {
      codeHash: "0x" + "545950455f4944".padStart(64, "0"),
      hashType: "type",
      cellDeps: [],
    },
    [ccc.KnownScript.Secp256k1Blake160]: {
      codeHash: scriptHash(secpType),
      hashType: "type",
      cellDeps: [{ cellDep: { outPoint: { txHash: genesis.transactions[1].hash, index: 0 }, depType: "depGroup" } }],
    },
  } satisfies Partial<Record<ccc.KnownScript, ccc.ScriptInfoLike>>;

  const client = new ccc.ClientPublicTestnet({ url: RPC_URL, fallbacks: [], scripts });
  if (new URL(client.url).origin !== new URL(RPC_URL).origin) {
    throw new Error("Invalid Devnet RPC");
  }
  return client;
}

export async function connectDevnet() {
  const identity = await assertLocalDevnet();
  const client = await createDevnetClient();
  return { client, identity };
}

export function devnetSigner(client: ccc.Client, account: number) {
  return new DevnetSecp256k1Signer(client, loadDevnetKey(account));
}

export async function waitForCommit(txHash: string, attempts = 90) {
  let last = "unknown";
  for (let attempt = 0; attempt < attempts; attempt++) {
    const result = await rpc("get_transaction", [txHash]);
    last = result?.tx_status?.status ?? "unknown";
    if (last === "committed") {
      return { status: last, blockHash: result.tx_status.block_hash as string };
    }
    if (last === "rejected") {
      throw new Error(`Transaction rejected: ${JSON.stringify(result.tx_status)}`);
    }
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  throw new Error(`Transaction ${txHash} not committed (last status ${last})`);
}

export async function getTransactionStatus(txHash: string) {
  const result = await rpc("get_transaction", [txHash]);
  const status: string = result?.tx_status?.status ?? "unknown";
  let blockNumber: bigint | undefined;
  if (status === "committed") {
    const header = await rpc("get_header", [result.tx_status.block_hash]);
    blockNumber = BigInt(header.number);
  }
  return { status, blockNumber, transaction: result?.transaction };
}

export async function getLiveCell(txHash: string, index: number) {
  return rpc("get_live_cell", [{ tx_hash: txHash, index: "0x" + index.toString(16) }, true]);
}

/**
 * Finds the committed transaction that consumed an out point, using the
 * indexer's input-side lookup for the cell's lock. Returns undefined if no
 * committed transaction spends it.
 */
export async function findConsumingTransaction(
  outPoint: { txHash: string; index: number },
  lock: ccc.Script
) {
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const result = await rpc("get_transactions", [
      {
        script: { code_hash: lock.codeHash, hash_type: lock.hashType, args: lock.args },
        script_type: "lock",
        script_search_mode: "exact",
      },
      "asc",
      "0x64",
      cursor ?? null,
    ]);
    for (const tx of result.objects) {
      if (tx.io_type !== "input") continue;
      const detail = await rpc("get_transaction", [tx.tx_hash]);
      const input = detail.transaction.inputs[Number(tx.io_index)];
      if (
        input.previous_output.tx_hash === outPoint.txHash &&
        Number(input.previous_output.index) === outPoint.index
      ) {
        return { txHash: tx.tx_hash as string, blockNumber: BigInt(tx.block_number) };
      }
    }
    if (result.objects.length < 100) return undefined;
    cursor = result.last_cursor;
  }
  return undefined;
}

export function toScript(output: { code_hash: string; hash_type: string; args: string }): ccc.Script {
  return ccc.Script.from({
    codeHash: output.code_hash,
    hashType: output.hash_type as ccc.HashTypeLike,
    args: output.args,
  });
}

export function findOutputIndexByTypeArgs(tx: ccc.Transaction, args: ccc.HexLike): number {
  const index = tx.outputs.findIndex(output => output.type?.args === ccc.hexFrom(args));
  if (index < 0) {
    throw new Error(`Output with type args ${ccc.hexFrom(args)} not found`);
  }
  return index;
}

/** Capacity flow of a built transaction: inputs, outputs and fee in shannons. */
export async function capacityFlow(tx: ccc.Transaction, client: ccc.Client) {
  let inputs = 0n;
  for (const input of tx.inputs) {
    inputs += (await input.getCell(client)).cellOutput.capacity;
  }
  const outputs = tx.outputs.reduce((sum, output) => sum + output.capacity, 0n);
  return { inputs, outputs, fee: inputs - outputs };
}

export function readJson<T>(file: string): T | undefined {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : undefined;
}

export function writeJson(file: string, value: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n"
  );
}

export const ckb = (shannons: bigint) => `${ccc.fixedPointToString(shannons)} CKB`;
