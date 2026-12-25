import type { AppConfig } from "../config/config.js";
import { RequestStore } from "../database/request-store.js";
import { openDatabase, type Db } from "../database/schema.js";
import { cachedNetworkStatus, readNetworkStatus, type NetworkStatus } from "../fiber/network-status.js";
import { createNodes, type MerchantNode } from "../fiber/nodes.js";
import { createPayerObserver, type PayerObserver } from "../fiber/payer-view.js";
import type { PayerNode } from "../fiber/week06.js";
import { DemoPayer } from "../payments/demo-payer.js";
import { PaymentService } from "../payments/payment-service.js";
import { Catalog } from "../services/catalog.js";
import { createLogger, type Logger } from "../services/logger.js";

export interface Gateway {
  config: AppConfig;
  db: Db;
  logger: Logger;
  catalog: Catalog;
  store: RequestStore;
  payments: PaymentService;
  /** null outside the local Devnet. */
  demoPayer: DemoPayer | null;
  networkStatus: () => Promise<NetworkStatus>;
  startedAt: number;
}

/** Test doubles for the parts that would otherwise need running Fiber nodes. */
export interface GatewayOverrides {
  merchant?: MerchantNode;
  payer?: PayerNode;
  observePayer?: PayerObserver;
  networkStatus?: () => Promise<NetworkStatus>;
  logger?: Logger;
  now?: () => number;
}

export function createGateway(config: AppConfig, overrides: GatewayOverrides = {}): Gateway {
  const logger = overrides.logger ?? createLogger(config.logLevel);
  const nodes = createNodes(config);
  const db = openDatabase(config.databasePath);
  const store = new RequestStore(db, overrides.now);
  const catalog = new Catalog(config.prices);
  const payments = new PaymentService({
    store,
    catalog,
    merchant: overrides.merchant ?? nodes.toan3,
    // Toan1's node is only readable on the local Devnet.
    observePayer: overrides.observePayer ?? (config.demoPayerEnabled && !overrides.merchant ? createPayerObserver(nodes) : undefined),
    logger,
    invoiceExpirySeconds: config.invoiceExpirySeconds,
    now: overrides.now,
  });
  return {
    config,
    db,
    logger,
    catalog,
    store,
    payments,
    demoPayer: config.demoPayerEnabled ? new DemoPayer(overrides.payer ?? nodes.toan1, payments, store, config.paymentWaitMs) : null,
    networkStatus: cachedNetworkStatus(overrides.networkStatus ?? (() => readNetworkStatus(nodes))),
    startedAt: Date.now(),
  };
}
