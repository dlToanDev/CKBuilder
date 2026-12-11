// Node-only helpers (scripts, tests, dev-wallet). Never imported by browser code.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ccc } from "@ckb-ccc/core";

export function devKeyPath(account: number) {
  return path.join(os.homedir(), ".config", "offckb", `devnet-account-${account}.key`);
}

export function devKey(account: number): ccc.Hex | undefined {
  const file = devKeyPath(account);
  if (!fs.existsSync(file)) return undefined;
  const raw = fs.readFileSync(file, "utf8").trim();
  const key = raw.startsWith("0x") ? raw : `0x${raw}`;
  return /^0x[0-9a-fA-F]{64}$/.test(key) ? (key as ccc.Hex) : undefined;
}

/** Secp256k1-only signer (CCC would otherwise also look up AnyoneCanPay). */
export class DevnetKeySigner extends ccc.SignerCkbPrivateKey {
  override async getAddressObjs() {
    return [await this.getAddressObjSecp256k1()];
  }
  override async getRelatedScripts(txLike: ccc.TransactionLike) {
    const tx = ccc.Transaction.from(txLike);
    const { script } = await this.getAddressObjSecp256k1();
    for (const input of tx.inputs) {
      const { cellOutput } = await input.getCell(this.client);
      if (cellOutput.lock.eq(script)) {
        const { cellDeps } = await this.client.getKnownScript(ccc.KnownScript.Secp256k1Blake160);
        return [{ script, cellDeps }];
      }
    }
    return [];
  }
}

export function devSigner(client: ccc.Client, account: number) {
  const key = devKey(account);
  if (!key) throw new Error(`Missing ${devKeyPath(account)}`);
  return new DevnetKeySigner(client, key);
}
