// Minimal JSON-RPC 2.0 client over fetch. The three error classes let callers tell
// "the node never answered" apart from "the node answered with an error", which
// matters for payments: after a timeout we do not know whether the node accepted it.

export class RpcConnectionError extends Error {
  constructor(readonly url: string, cause: unknown) {
    super(`Cannot reach ${url}: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = "RpcConnectionError";
  }
}

export class RpcTimeoutError extends Error {
  constructor(readonly url: string, readonly method: string, readonly timeoutMs: number) {
    super(`${method} on ${url} did not answer within ${timeoutMs} ms`);
    this.name = "RpcTimeoutError";
  }
}

export class RpcResponseError extends Error {
  constructor(readonly method: string, readonly code: number, message: string) {
    super(message);
    this.name = "RpcResponseError";
  }
}

interface JsonRpcReply<T> {
  result?: T;
  error?: { code: number; message: string };
}

export class JsonRpcClient {
  private nextId = 1;

  constructor(readonly url: string, readonly timeoutMs = 15_000) {}

  async call<T>(method: string, params: unknown[] = []): Promise<T> {
    const body = JSON.stringify({ jsonrpc: "2.0", id: this.nextId++, method, params });
    let response: Response;
    try {
      response = await fetch(this.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "TimeoutError") {
        throw new RpcTimeoutError(this.url, method, this.timeoutMs);
      }
      throw new RpcConnectionError(this.url, (error as Error).cause ?? error);
    }

    if (!response.ok) {
      throw new RpcResponseError(method, response.status, `HTTP ${response.status} from ${this.url}`);
    }
    const reply = (await response.json()) as JsonRpcReply<T>;
    if (reply.error) throw new RpcResponseError(method, reply.error.code, reply.error.message);
    return reply.result as T;
  }
}
