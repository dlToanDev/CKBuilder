import { ccc } from "@ckb-ccc/core";
import { JsonRpcTransformers } from "@ckb-ccc/core/advanced";

export type DevAccount = { account: number; label: string; address: string; publicKey: ccc.Hex };

export class WalletRejectedError extends Error {
  constructor(message = "Request rejected by the wallet") {
    super(message);
    this.name = "WalletRejectedError";
  }
}

/**
 * Browser-side signer. It holds only the public key; signing is delegated to
 * the local dev-wallet service (server/devwallet.ts), which keeps Devnet keys
 * outside the browser and outside the repository.
 */
export class DevWalletSigner extends ccc.SignerCkbPublicKey {
  constructor(client: ccc.Client, readonly account: DevAccount, private readonly baseUrl = "/devwallet") {
    super(client, account.publicKey);
  }

  override async getAddressObjs() {
    return [await this.getAddressObjSecp256k1()];
  }

  // Only the standard Secp256k1 lock is managed (CCC would otherwise also look for ACP).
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

  override async signOnlyTransaction(txLike: ccc.TransactionLike): Promise<ccc.Transaction> {
    const tx = ccc.Transaction.from(txLike);
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/sign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: this.account.account, tx: JsonRpcTransformers.transactionFrom(tx) }),
      });
    } catch {
      throw new WalletRejectedError("Dev wallet unreachable (is `npm run devwallet` running?)");
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new WalletRejectedError(body.error ?? `Dev wallet refused (HTTP ${response.status})`);
    return JsonRpcTransformers.transactionTo(body.tx);
  }
}

export async function listDevAccounts(baseUrl = "/devwallet"): Promise<DevAccount[]> {
  const response = await fetch(`${baseUrl}/accounts`).catch(() => undefined);
  if (!response?.ok) throw new WalletRejectedError("Dev wallet unreachable (is `npm run devwallet` running?)");
  return (await response.json()).accounts;
}
