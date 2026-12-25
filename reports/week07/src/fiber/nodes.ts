import type { AppConfig } from "../config/config.js";
import { FiberClient, JsonRpcClient } from "./week06.js";

export function createNodes(config: AppConfig) {
  const fiber = (url: string) => new FiberClient(url, config.rpcTimeoutMs);
  return {
    toan1: fiber(config.rpc.toan1),
    toan2: fiber(config.rpc.toan2),
    toan3: fiber(config.rpc.toan3),
    ckb: new JsonRpcClient(config.rpc.ckb, config.rpcTimeoutMs),
  };
}

export type Nodes = ReturnType<typeof createNodes>;
/** What the gateway needs from the merchant node. Tests replace it with a fake. */
export type MerchantNode = Pick<FiberClient, "newInvoice" | "getInvoice">;
