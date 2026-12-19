// Lesson 02: a small payment service on top of the Fiber RPC.
// The payee node creates invoices; the payer node pays them; status is always read back
// from the node instead of being assumed from the send_payment reply.

import { ckbToShannons, fromHex } from "../../shared/amounts.js";
import {
  FINAL_PAYMENT_STATUSES,
  invoiceAmount,
  invoiceDescription,
  invoiceExpiresAt,
  invoicePayee,
  sleep,
  type FiberClient,
  type InvoiceStatus,
  type PaymentStatus,
} from "../../shared/fiber.js";
import { RpcConnectionError, RpcResponseError, RpcTimeoutError } from "../../shared/rpc.js";

export const MAX_INVOICE_CKB = "1000";
const MAX_EXPIRY_SECONDS = 24n * 60n * 60n;

export type PaymentErrorCode =
  | "INVALID_INPUT"
  | "INVALID_INVOICE"
  | "INVOICE_EXPIRED"
  | "RPC_UNAVAILABLE"
  | "RPC_TIMEOUT"
  | "NODE_REJECTED";

export class PaymentServiceError extends Error {
  constructor(readonly code: PaymentErrorCode, message: string) {
    super(message);
    this.name = "PaymentServiceError";
  }
}

/** Converts a low-level RPC error into a service error with a clear code. */
export function toServiceError(action: string, error: unknown): Error {
  if (error instanceof RpcTimeoutError) return new PaymentServiceError("RPC_TIMEOUT", `${action}: ${error.message}`);
  if (error instanceof RpcConnectionError) return new PaymentServiceError("RPC_UNAVAILABLE", `${action}: ${error.message}`);
  if (error instanceof RpcResponseError) {
    const code = /expired/i.test(error.message) ? "INVOICE_EXPIRED" : "NODE_REJECTED";
    return new PaymentServiceError(code, `${action}: ${error.message}`);
  }
  return error as Error;
}

async function callNode<T>(action: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw toServiceError(action, error);
  }
}

export function parseAmount(amountCkb: string): bigint {
  let shannons: bigint;
  try {
    shannons = ckbToShannons(amountCkb);
  } catch (error) {
    throw new PaymentServiceError("INVALID_INPUT", (error as Error).message);
  }
  if (shannons <= 0n) throw new PaymentServiceError("INVALID_INPUT", "Amount must be greater than 0");
  if (shannons > ckbToShannons(MAX_INVOICE_CKB)) {
    throw new PaymentServiceError("INVALID_INPUT", `Amount must not exceed ${MAX_INVOICE_CKB} CKB in this demo`);
  }
  return shannons;
}

export interface CreatedInvoice {
  paymentHash: string;
  invoiceAddress: string;
  amount: bigint;
  expiresAt?: number;
}

export async function createInvoice(
  payee: FiberClient,
  input: { amountCkb: string; description: string; expirySeconds?: number },
): Promise<CreatedInvoice> {
  const amount = parseAmount(input.amountCkb);
  const expiry = BigInt(input.expirySeconds ?? 900);
  if (expiry <= 0n || expiry > MAX_EXPIRY_SECONDS) {
    throw new PaymentServiceError("INVALID_INPUT", "Expiry must be between 1 second and 24 hours");
  }
  const result = await callNode("new_invoice", () =>
    payee.newInvoice({ amount, description: input.description, expirySeconds: expiry }),
  );
  return {
    paymentHash: result.invoice.data.payment_hash,
    invoiceAddress: result.invoice_address,
    amount: invoiceAmount(result.invoice),
    expiresAt: invoiceExpiresAt(result.invoice),
  };
}

export interface InvoiceInfo {
  paymentHash: string;
  status: InvoiceStatus;
  amount: bigint;
  description?: string;
  expiresAt?: number;
}

export async function getInvoice(payee: FiberClient, paymentHash: string): Promise<InvoiceInfo> {
  if (!/^0x[0-9a-f]{64}$/i.test(paymentHash)) {
    throw new PaymentServiceError("INVALID_INPUT", "Payment hash must be 32 bytes of 0x-prefixed hex");
  }
  const result = await callNode("get_invoice", () => payee.getInvoice(paymentHash));
  return {
    paymentHash,
    status: result.status,
    amount: invoiceAmount(result.invoice),
    description: invoiceDescription(result.invoice),
    expiresAt: invoiceExpiresAt(result.invoice),
  };
}

export interface DecodedInvoice {
  paymentHash: string;
  amount: bigint;
  payee?: string;
  expiresAt?: number;
}

/** Decodes an invoice string on the payer's node and rejects expired invoices up front. */
export async function decodeInvoice(payer: Pick<FiberClient, "parseInvoice">, invoiceAddress: string): Promise<DecodedInvoice> {
  const text = invoiceAddress.trim();
  // Prefix is the currency (fibb mainnet, fibt testnet, fibd devnet) followed by the amount
  // digits, so a 5 CKB devnet invoice starts with "fibd500000000…".
  if (!/^fib[bdt][0-9a-z]+$/i.test(text)) {
    throw new PaymentServiceError("INVALID_INVOICE", "Not a Fiber invoice (expected fibd…)");
  }
  if (!text.toLowerCase().startsWith("fibd")) {
    throw new PaymentServiceError("INVALID_INVOICE", "Only devnet invoices (fibd…) are accepted");
  }
  let invoice;
  try {
    invoice = await payer.parseInvoice(text);
  } catch (error) {
    // The node answered but could not decode it (bad checksum, wrong format, ...)
    if (error instanceof RpcResponseError) throw new PaymentServiceError("INVALID_INVOICE", error.message);
    throw toServiceError("parse_invoice", error);
  }
  const decoded = {
    paymentHash: invoice.data.payment_hash,
    amount: invoiceAmount(invoice),
    payee: invoicePayee(invoice),
    expiresAt: invoiceExpiresAt(invoice),
  };
  if (decoded.expiresAt !== undefined && decoded.expiresAt <= Date.now()) {
    throw new PaymentServiceError("INVOICE_EXPIRED", `Invoice expired at ${new Date(decoded.expiresAt).toISOString()}`);
  }
  return decoded;
}

export interface PaymentInfo {
  paymentHash: string;
  status: PaymentStatus;
  fee: bigint;
  failedError: string | null;
}

export async function sendPayment(payer: FiberClient, invoiceAddress: string): Promise<PaymentInfo> {
  await decodeInvoice(payer, invoiceAddress);
  const result = await callNode("send_payment", () => payer.sendPayment({ invoice: invoiceAddress.trim() }));
  return { paymentHash: result.payment_hash, status: result.status, fee: fromHex(result.fee), failedError: result.failed_error };
}

/** Reads the payment from the payer's node, optionally waiting for a final status. */
export async function getPaymentStatus(
  payer: FiberClient,
  paymentHash: string,
  waitForFinalMs = 0,
): Promise<PaymentInfo> {
  const deadline = Date.now() + waitForFinalMs;
  for (;;) {
    const p = await callNode("get_payment", () => payer.getPayment(paymentHash));
    const info = { paymentHash, status: p.status, fee: fromHex(p.fee), failedError: p.failed_error };
    if (FINAL_PAYMENT_STATUSES.includes(p.status) || Date.now() >= deadline) return info;
    await sleep(500);
  }
}
