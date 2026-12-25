// The pay-per-request workflow. Two rules hold everywhere in this file:
//   1. Only the merchant node's answer can mark a request as PAID.
//   2. Only the caller that wins claimExecution() runs the API.

import { RequestStore } from "../database/request-store.js";
import type { MerchantNode } from "../fiber/nodes.js";
import type { PayerObserver } from "../fiber/payer-view.js";
import { invoiceAmount, invoiceDescription, invoiceExpiresAt, RpcResponseError } from "../fiber/week06.js";
import { GatewayError } from "../gateway/errors.js";
import type { Catalog } from "../services/catalog.js";
import type { Logger } from "../services/logger.js";
import type { ApiId, ApiRequestRow, RequestRecord } from "../types/domain.js";
import { canonicalJson, hashClientKey, hashPayload, invoiceDescriptionFor, newClientKey, newRequestId } from "./binding.js";
import { AWAITING_STATUSES } from "./state-machine.js";

export interface SubmitInput {
  apiId: ApiId;
  body: unknown;
  clientKey?: string;
  idempotencyKey?: string;
  /** Set when the client comes back for the result of an earlier request. */
  requestId?: string;
  /** Optional claim of which payment the client made; checked against the request. */
  paymentHash?: string;
}

export type SubmitResult =
  | { kind: "PAYMENT_REQUIRED"; record: RequestRecord; clientKey: string }
  | { kind: "COMPLETED"; record: RequestRecord; result: unknown; replayed: boolean };

export interface PaymentServiceOptions {
  store: RequestStore;
  catalog: Catalog;
  merchant: MerchantNode;
  observePayer?: PayerObserver;
  logger: Logger;
  invoiceExpirySeconds: number;
  now?: () => number;
}

/** An unpaid check this recent means a later "Paid" answer is close to the real moment. */
const FRESH_CHECK_MS = 2_000;

export class PaymentService {
  private readonly store: RequestStore;
  private readonly now: () => number;
  /** Invoice creations in progress, so simultaneous retries share one invoice. */
  private readonly creatingInvoice = new Map<string, Promise<void>>();
  private readonly lastSeenUnpaid = new Map<string, number>();
  /** Fee and duration lookups in progress. A receipt waits for them, whoever saw the payment first. */
  private readonly readingDetails = new Map<string, Promise<void>>();

  constructor(private readonly options: PaymentServiceOptions) {
    this.store = options.store;
    this.now = options.now ?? Date.now;
  }

  async submit(input: SubmitInput): Promise<SubmitResult> {
    const api = this.options.catalog.get(input.apiId);
    // Validation comes first: bad input never reaches the database or the Fiber node.
    const parsed = api.schema.safeParse(input.body);
    if (!parsed.success) {
      throw new GatewayError("INVALID_INPUT", "The request input is not valid", {
        issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    if (!input.clientKey && (input.requestId || input.idempotencyKey)) {
      throw new GatewayError("CLIENT_KEY_REQUIRED", "X-Client-Key is required together with X-Request-Id or Idempotency-Key");
    }
    const clientKey = input.clientKey ?? newClientKey();
    const ownerHash = hashClientKey(clientKey);
    const payloadHash = hashPayload(input.apiId, parsed.data);

    let request: ApiRequestRow;
    if (input.requestId) {
      request = this.requireOwned(input.requestId, clientKey);
      if (request.payload_hash !== payloadHash) {
        throw new GatewayError("PAYLOAD_MISMATCH", "This payment belongs to a different API or request body", { requestId: request.id });
      }
    } else {
      const created = this.store.createRequest({
        id: newRequestId(),
        api_id: input.apiId,
        owner_hash: ownerHash,
        idempotency_key: input.idempotencyKey ?? null,
        payload: canonicalJson(parsed.data),
        payload_hash: payloadHash,
        amount_shannons: api.price.toString(),
      });
      request = created.request;
      if (!created.created && request.payload_hash !== payloadHash) {
        throw new GatewayError("IDEMPOTENCY_CONFLICT", "This Idempotency-Key was already used with a different request", { requestId: request.id });
      }
    }

    await this.ensureInvoice(request.id);
    const record = this.require(request.id);
    if (input.paymentHash && input.paymentHash.toLowerCase() !== record.invoice?.payment_hash.toLowerCase()) {
      this.store.addEvent(request.id, "PAYMENT_HASH_REJECTED", { presented: input.paymentHash });
      throw new GatewayError("PAYMENT_HASH_MISMATCH", "That payment hash belongs to another request", { requestId: request.id });
    }
    return this.resolve(request.id, clientKey);
  }

  /** Checks the payment if it is still open, then either returns the result or asks for payment. */
  private async resolve(id: string, clientKey: string): Promise<SubmitResult> {
    const record = await this.verify(id);
    switch (record.request.status) {
      case "PAYMENT_REQUIRED":
      case "PAYMENT_PENDING":
      case "PAYMENT_FAILED":
        return { kind: "PAYMENT_REQUIRED", record, clientKey };
      case "EXPIRED":
        throw new GatewayError("INVOICE_EXPIRED", "The invoice expired without a payment. Send a new request.", { requestId: id });
      default:
        return this.execute(id);
    }
  }

  /** Runs the API if this caller wins the claim; otherwise returns what the winner stored. */
  private execute(id: string): SubmitResult {
    const claimed = this.store.claimExecution(id);
    if (claimed) {
      const { request } = this.require(id);
      const api = this.options.catalog.get(request.api_id);
      try {
        // Runs on the stored payload that was paid for, not on what this call sent.
        const output = (api.run as (input: unknown) => unknown)(JSON.parse(request.payload));
        this.store.completeExecution(id, output);
        this.options.logger.info("api executed", { requestId: id, api: request.api_id });
      } catch (error) {
        this.store.failExecution(id, (error as Error).message);
        this.options.logger.error("api execution failed", { requestId: id, error: (error as Error).message });
      }
    }
    const record = this.require(id);
    if (record.request.status === "COMPLETED") {
      return { kind: "COMPLETED", record, result: JSON.parse(record.execution!.result!), replayed: !claimed };
    }
    if (record.request.status === "EXECUTING") {
      throw new GatewayError("EXECUTION_IN_PROGRESS", "The request is being executed. Try again shortly.", { requestId: id });
    }
    throw new GatewayError("EXECUTION_FAILED", "The API failed after payment. Retry this request; no new payment is needed.", { requestId: id });
  }

  private async ensureInvoice(id: string): Promise<void> {
    if (this.require(id).request.status !== "CREATED") return;
    let running = this.creatingInvoice.get(id);
    if (!running) {
      running = this.createInvoice(id).finally(() => this.creatingInvoice.delete(id));
      this.creatingInvoice.set(id, running);
    }
    await running;
  }

  private async createInvoice(id: string): Promise<void> {
    const { request } = this.require(id);
    const amount = BigInt(request.amount_shannons);
    const description = invoiceDescriptionFor(id, request.payload_hash);
    const created = await this.options.merchant.newInvoice({
      amount,
      description,
      expirySeconds: BigInt(this.options.invoiceExpirySeconds),
    });
    if (invoiceAmount(created.invoice) !== amount) {
      throw new GatewayError("AMOUNT_MISMATCH", "The merchant node returned an invoice for another amount", { requestId: id });
    }
    this.store.attachInvoice({
      payment_hash: created.invoice.data.payment_hash,
      request_id: id,
      invoice: created.invoice_address,
      amount_shannons: request.amount_shannons,
      description,
      node_status: "Open",
      created_at: this.now(),
      expires_at: invoiceExpiresAt(created.invoice) ?? this.now() + this.options.invoiceExpirySeconds * 1000,
    });
    this.lastSeenUnpaid.set(id, this.now());
    this.options.logger.info("invoice created", { requestId: id, api: request.api_id, amountShannons: request.amount_shannons });
  }

  /**
   * Asks the merchant node about the invoice and stores what it says. Safe to call at any time.
   * The node is asked even after the expiry time, because the invoice may have been paid just
   * before it; only the node's own "Expired" ends the request.
   */
  async verify(id: string): Promise<RequestRecord> {
    await this.readingDetails.get(id);
    const record = this.require(id);
    const { request, invoice } = record;
    if (!invoice || !AWAITING_STATUSES.includes(request.status)) return record;

    let answer;
    try {
      answer = await this.options.merchant.getInvoice(invoice.payment_hash);
    } catch (error) {
      if (error instanceof RpcResponseError && /not found/i.test(error.message) && invoice.expires_at < this.now()) {
        this.expire(id, "The merchant node no longer knows this invoice");
        return this.require(id);
      }
      throw error;
    }

    if (answer.status === "Paid") {
      const paid = invoiceAmount(answer.invoice);
      if (answer.invoice.data.payment_hash.toLowerCase() !== invoice.payment_hash.toLowerCase()) {
        this.reject(id, "INVOICE_MISMATCH", "The merchant node answered for another payment hash");
      }
      if (paid !== BigInt(request.amount_shannons)) {
        this.reject(id, "AMOUNT_MISMATCH", `The invoice amount is ${paid} shannons, expected ${request.amount_shannons}`);
      }
      if (invoiceDescription(answer.invoice) !== invoiceDescriptionFor(id, request.payload_hash)) {
        this.reject(id, "INVOICE_MISMATCH", "The paid invoice is not bound to this request");
      }
      const observedAt = this.now();
      if (this.store.markPaid(id, invoice.payment_hash, paid)) {
        this.options.logger.info("payment verified by merchant", { requestId: id, amountShannons: paid.toString() });
        const details = this.recordPayerView(id, invoice.payment_hash, paid, observedAt).finally(() => {
          this.readingDetails.delete(id);
          this.lastSeenUnpaid.delete(id);
        });
        this.readingDetails.set(id, details);
      }
      await this.readingDetails.get(id);
      return this.require(id);
    }

    this.store.setInvoiceNodeStatus(invoice.payment_hash, answer.status);
    if (answer.status === "Expired" || answer.status === "Cancelled") {
      this.expire(id, `Merchant node reports the invoice as ${answer.status}`);
    } else {
      this.lastSeenUnpaid.set(id, this.now());
      // "Received" means the funds are locked but not settled yet: still not paid.
      if (answer.status === "Received") this.store.markPaymentPending(id, invoice.payment_hash, "external");
    }
    return this.require(id);
  }

  private reject(id: string, code: "AMOUNT_MISMATCH" | "INVOICE_MISMATCH", message: string): never {
    this.store.addEvent(id, "VERIFICATION_REJECTED", { code, message });
    this.options.logger.warn("payment verification rejected", { requestId: id, code });
    throw new GatewayError(code, message, { requestId: id });
  }

  private expire(id: string, reason: string) {
    this.lastSeenUnpaid.delete(id);
    this.store.transition(id, AWAITING_STATUSES, "EXPIRED", "INVOICE_EXPIRED", { reason });
  }

  /** Fee, route and duration are extra information. If they cannot be read they stay empty. */
  private async recordPayerView(id: string, paymentHash: string, amount: bigint, observedAt: number) {
    if (!this.options.observePayer) return;
    try {
      const view = await this.options.observePayer(paymentHash, amount);
      if (!view) return;
      const lastUnpaid = this.lastSeenUnpaid.get(id);
      const timely = lastUnpaid !== undefined && observedAt - lastUnpaid <= FRESH_CHECK_MS;
      this.store.recordPaymentDetails(paymentHash, {
        fee_shannons: view.fee.toString(),
        route: view.route ? JSON.stringify(view.route.hops) : null,
        route_basis: view.route?.basis ?? null,
        // Without a recent unpaid check we do not know when the payment settled.
        duration_ms: timely ? Math.max(0, observedAt - view.submittedAt) : null,
      });
    } catch (error) {
      this.options.logger.warn("payer details unavailable", { requestId: id, error: (error as Error).message });
    }
  }

  /** Loads a request and checks that the caller owns it. */
  requireOwned(id: string, clientKey: string | undefined): ApiRequestRow {
    const request = this.store.getRequest(id);
    if (!request) throw new GatewayError("NOT_FOUND", "Unknown request");
    if (!clientKey) throw new GatewayError("CLIENT_KEY_REQUIRED", "X-Client-Key is required");
    if (request.owner_hash !== hashClientKey(clientKey)) {
      throw new GatewayError("NOT_REQUEST_OWNER", "This request belongs to another client");
    }
    return request;
  }

  require(id: string): RequestRecord {
    const record = this.store.getRecord(id);
    if (!record) throw new GatewayError("NOT_FOUND", "Unknown request");
    return record;
  }

  /**
   * Runs once at startup. An execution that was cut off by a crash becomes retryable, and
   * open invoices are checked again, so a payment made while the gateway was down counts.
   */
  async recover(): Promise<{ interrupted: number; checked: number }> {
    const interrupted = this.store.idsWithStatus(["EXECUTING"]);
    for (const id of interrupted) this.store.failExecution(id, "The gateway stopped during execution");
    return { interrupted: interrupted.length, checked: await this.checkOpenRequests() };
  }

  /** One pass over every open invoice. Errors are logged so that one request cannot stop the rest. */
  async checkOpenRequests(): Promise<number> {
    const abandoned = this.now() - this.options.invoiceExpirySeconds * 1000;
    for (const id of this.store.idsWithStatus(["CREATED"])) {
      if (this.creatingInvoice.has(id) || this.require(id).request.created_at > abandoned) continue;
      this.store.transition(id, ["CREATED"], "EXPIRED", "INVOICE_NEVER_CREATED");
    }
    let checked = 0;
    for (const id of this.store.idsWithStatus(AWAITING_STATUSES)) {
      try {
        await this.verify(id);
        checked++;
      } catch (error) {
        this.options.logger.debug("open request check failed", { requestId: id, error: (error as Error).message });
      }
    }
    return checked;
  }
}
