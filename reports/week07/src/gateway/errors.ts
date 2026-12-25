import {
  PaymentServiceError,
  RpcConnectionError,
  RpcResponseError,
  RpcTimeoutError,
} from "../fiber/week06.js";
import { ERROR_CODES, type ErrorCode } from "./error-codes.js";

export type { ErrorCode };

export class GatewayError extends Error {
  readonly status: number;
  constructor(readonly code: ErrorCode, message: string, readonly details: Record<string, unknown> = {}) {
    super(message);
    this.name = "GatewayError";
    this.status = ERROR_CODES[code].status;
  }
}

/** Maps low-level Fiber errors to API errors. Node addresses are left out of the message. */
export function classifyError(error: unknown): GatewayError {
  if (error instanceof GatewayError) return error;
  if (error instanceof RpcTimeoutError) {
    return new GatewayError("FIBER_TIMEOUT", `The Fiber node did not answer ${error.method} in time`);
  }
  if (error instanceof RpcConnectionError) {
    return new GatewayError("FIBER_UNAVAILABLE", "The Fiber node cannot be reached");
  }
  if (error instanceof RpcResponseError) {
    return new GatewayError("FIBER_REJECTED", `The Fiber node rejected ${error.method}: ${error.message}`);
  }
  if (error instanceof PaymentServiceError) {
    if (error.code === "RPC_TIMEOUT") return new GatewayError("FIBER_TIMEOUT", "The Fiber node did not answer in time");
    if (error.code === "RPC_UNAVAILABLE") return new GatewayError("FIBER_UNAVAILABLE", "The Fiber node cannot be reached");
    if (error.code === "INVOICE_EXPIRED") return new GatewayError("INVOICE_EXPIRED", error.message);
    return new GatewayError("FIBER_REJECTED", error.message);
  }
  return new GatewayError("INTERNAL_ERROR", "Unexpected gateway error");
}
