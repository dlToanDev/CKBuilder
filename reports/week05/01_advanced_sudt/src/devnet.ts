import fs from "node:fs";
import { ccc } from "@ckb-ccc/core";

export const RPC_URL = "http://127.0.0.1:8114";

type OffckbScripts = {
  devnet?: {
    sudt?: { script?: ccc.ScriptInfoLike };
  };
};

export function getDevnetSudtScript(exported: OffckbScripts): ccc.ScriptInfo {
  const script = exported.devnet?.sudt?.script;

  if (!script || !script.cellDeps?.length) {
    throw new Error(
      "Missing Devnet sUDT script or cell dependency in data/system-scripts.json. " +
      "Refresh it with: offckb system-scripts --output data/system-scripts.json"
    );
  }

  return ccc.ScriptInfo.from(script);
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
        const { cellDeps } = await this.client.getKnownScript(
          ccc.KnownScript.Secp256k1Blake160
        );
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
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params,
    }),
  });

  const data = await response.json();

  if (data.error) {
    throw new Error(JSON.stringify(data.error));
  }

  return data.result;
}

export async function connectDevnet() {
  const privateKey = process.env.CKB_PRIVATE_KEY;

  if (!privateKey) {
    throw new Error("Missing CKB_PRIVATE_KEY");
  }

  const genesis = await rpc("get_block_by_number", ["0x0"]);

  const secpType = genesis.transactions[0].outputs[1].type;
  const depGroupHash = genesis.transactions[1].hash;

  const codeHash = ccc.Script.from({
    codeHash: secpType.code_hash,
    hashType: secpType.hash_type,
    args: secpType.args,
  }).hash();

  const daoType = genesis.transactions[0].outputs[2].type;

  if (!daoType) {
    throw new Error("Nervos DAO genesis script not found");
  }

  const daoCodeHash = ccc.Script.from({
    codeHash: daoType.code_hash,
    hashType: daoType.hash_type,
    args: daoType.args,
  }).hash();

  const systemScripts = JSON.parse(
    fs.readFileSync(new URL("../data/system-scripts.json", import.meta.url), "utf8")
  );

  const scripts = {
    // OffCKB exports networks and snake_case names; CCC expects KnownScript keys.
    [ccc.KnownScript.SUdt]: getDevnetSudtScript(systemScripts),
    [ccc.KnownScript.NervosDao]: {
      codeHash: daoCodeHash,
      hashType: "type",
      cellDeps: [
        {
          cellDep: {
            outPoint: {
              txHash: genesis.transactions[0].hash,
              index: 2,
            },
            depType: "code",
          },
        },
      ],
    },

    [ccc.KnownScript.TypeId]: {
      codeHash: "0x" + "545950455f4944".padStart(64, "0"),
      hashType: "type",
      cellDeps: [],
    },

    [ccc.KnownScript.Secp256k1Blake160]: {
      codeHash,
      hashType: "type",
      cellDeps: [
        {
          cellDep: {
            outPoint: {
              txHash: depGroupHash,
              index: 0,
            },
            depType: "depGroup",
          },
        },
      ],
    },
  } satisfies Partial<Record<ccc.KnownScript, ccc.ScriptInfoLike>>;

  const client = new ccc.ClientPublicTestnet({
    url: RPC_URL,
    fallbacks: [],
    scripts,
  });

  console.log("CCC Client RPC:", client.url);

  if (new URL(client.url).origin !== new URL(RPC_URL).origin) {
    throw new Error("Invalid Devnet RPC");
  }

  const signer = new DevnetSecp256k1Signer(
    client,
    privateKey.startsWith("0x")
      ? privateKey
      : `0x${privateKey}`
  );

  const chainInfo = await rpc("get_blockchain_info");

  if (chainInfo.chain !== "ckb_dev") {
    throw new Error("Expected local CKB Devnet");
  }

  console.log("Chain:", chainInfo.chain);
  console.log("Signer Mode: Secp256k1 Only");

  return { client, signer };
}
