import { ccc } from "@ckb-ccc/core";
import type { SporeScriptInfoLike } from "@ckb-ccc/spore";
import systemScripts from "../config/system-scripts.json";

type ScriptJson = { script: ccc.ScriptInfoLike };
const devnet = (systemScripts as { devnet: Record<string, ScriptJson> }).devnet;

/** Public network genesis hashes: the app refuses to operate on them. */
const PUBLIC_GENESIS: Record<string, string> = {
  "0x92b197aa1fba0f63633922c61c92375c9c074a93e85963554f5499fe1450d0e5": "mainnet",
  "0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606": "testnet",
};

export function scriptInfo(name: string): ccc.ScriptInfo {
  const entry = devnet[name];
  if (!entry?.script?.cellDeps?.length) throw new Error(`Devnet script "${name}" missing from system-scripts.json`);
  return ccc.ScriptInfo.from(entry.script);
}

export const SCRIPTS = {
  sudt: () => scriptInfo("sudt"),
  xudt: () => scriptInfo("xudt"),
  spore: (): SporeScriptInfoLike => ({ ...devnet.spore.script, cobuild: true }),
  cluster: (): SporeScriptInfoLike => ({ ...devnet.spore_cluster.script, cobuild: true }),
};

export async function rawRpc<T = unknown>(rpcUrl: string, method: string, params: unknown[] = []): Promise<T> {
  let response: Response;
  try {
    response = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  } catch (error) {
    throw new RpcError(`Devnet RPC unreachable (${rpcUrl}). Is 'offckb node' running?`, error);
  }
  if (!response.ok) throw new RpcError(`Devnet RPC HTTP ${response.status}`);
  const data = await response.json();
  if (data.error) throw new RpcError(`${method}: ${data.error.message ?? JSON.stringify(data.error)}`);
  return data.result as T;
}

export class RpcError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "RpcError";
  }
}

export type NetworkInfo = { chain: string; genesisHash: string; tip: bigint; epoch: string; ok: boolean; reason?: string };

/** Network identity check used before any read or signature. */
export async function identifyNetwork(rpcUrl: string): Promise<NetworkInfo> {
  const [info, genesisHash, tip] = await Promise.all([
    rawRpc<{ chain: string }>(rpcUrl, "get_blockchain_info"),
    rawRpc<string>(rpcUrl, "get_block_hash", ["0x0"]),
    rawRpc<{ number: string; epoch: string }>(rpcUrl, "get_tip_header"),
  ]);
  const e = BigInt(tip.epoch);
  const epoch = `${e & 0xffffffn} ${(e >> 24n) & 0xffffn}/${(e >> 40n) & 0xffffn}`;
  const base = { chain: info.chain, genesisHash, tip: BigInt(tip.number), epoch };
  if (PUBLIC_GENESIS[genesisHash]) return { ...base, ok: false, reason: `Refusing ${PUBLIC_GENESIS[genesisHash]}` };
  if (info.chain !== "ckb_dev") return { ...base, ok: false, reason: `Expected ckb_dev, got ${info.chain}` };
  return { ...base, ok: true };
}

/** CCC client for the local Devnet; genesis system scripts are read from the node. */
export async function createDevnetClient(rpcUrl: string) {
  type GenesisTx = { hash: string; outputs: { type: { code_hash: string; hash_type: string; args: string } | null }[] };
  const genesis = await rawRpc<{ transactions: GenesisTx[] }>(rpcUrl, "get_block_by_number", ["0x0"]);
  const typeHash = (t: GenesisTx["outputs"][number]["type"]) =>
    ccc.Script.from({ codeHash: t!.code_hash, hashType: t!.hash_type as ccc.HashTypeLike, args: t!.args }).hash();

  const scripts = {
    [ccc.KnownScript.NervosDao]: {
      codeHash: typeHash(genesis.transactions[0].outputs[2].type),
      hashType: "type",
      cellDeps: [{ cellDep: { outPoint: { txHash: genesis.transactions[0].hash, index: 2 }, depType: "code" } }],
    },
    [ccc.KnownScript.TypeId]: { codeHash: "0x" + "545950455f4944".padStart(64, "0"), hashType: "type", cellDeps: [] },
    [ccc.KnownScript.Secp256k1Blake160]: {
      codeHash: typeHash(genesis.transactions[0].outputs[1].type),
      hashType: "type",
      cellDeps: [{ cellDep: { outPoint: { txHash: genesis.transactions[1].hash, index: 0 }, depType: "depGroup" } }],
    },
  } satisfies Partial<Record<ccc.KnownScript, ccc.ScriptInfoLike>>;

  return new ccc.ClientPublicTestnet({ url: rpcUrl, fallbacks: [], scripts });
}

/** Browser: same-origin proxy (see vite.config.ts). Node: direct local RPC. */
export function defaultRpcUrl() {
  if (typeof window !== "undefined" && window.location) return `${window.location.origin}/rpc`;
  return process.env.CKB_RPC_URL ?? "http://127.0.0.1:8114";
}
