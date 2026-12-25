import { useCallback, useEffect, useState } from "react";
import { callApi, getJson, payWithToan1, type ApiError, type ApiResult, type PaymentView, type Quote } from "../services/api";

/** Everything the Playground knows about one request. All of it comes from the gateway. */
export interface Exchange {
  path: string;
  body: string;
  httpStatus: number;
  quote: Quote | null;
  payment: PaymentView | null;
  paid: ApiResult | null;
  error: ApiError | null;
}

const STORAGE_KEY = "fiber-api-pay.exchange";
const FINISHED = ["COMPLETED", "EXPIRED"];

function restore(): Exchange | null {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null") as Exchange | null;
  } catch {
    return null;
  }
}

export function usePaidRequest() {
  const [exchange, setExchange] = useState<Exchange | null>(restore);
  const [busy, setBusy] = useState<"sending" | "paying" | null>(null);

  // A page reload must not lose a request that is already paid.
  useEffect(() => {
    if (exchange?.quote) sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...exchange, error: null }));
    else sessionStorage.removeItem(STORAGE_KEY);
  }, [exchange]);

  const send = useCallback(async (path: string, body: string) => {
    setBusy("sending");
    setExchange(null);
    const base = { path, body, quote: null, payment: null, paid: null, error: null };
    try {
      const reply = await callApi(path, body);
      if (reply.status === 402) {
        const payment = await getJson<PaymentView>(`/api/payments/${reply.quote.requestId}`);
        setExchange({ ...base, httpStatus: 402, quote: reply.quote, payment });
      } else {
        setExchange({ ...base, httpStatus: 200, paid: reply.paid });
      }
    } catch (error) {
      setExchange({ ...base, httpStatus: (error as ApiError).status, error: error as ApiError });
    } finally {
      setBusy(null);
    }
  }, []);

  const requestId = exchange?.quote?.requestId;
  const status = exchange?.payment?.status;
  const update = useCallback(
    (id: string, change: Partial<Exchange>) => setExchange((old) => (old?.quote?.requestId === id ? { ...old, ...change } : old)),
    [],
  );

  const pay = useCallback(async () => {
    if (!requestId) return;
    setBusy("paying");
    try {
      const { payment } = await payWithToan1(requestId);
      update(requestId, { payment, error: null });
    } catch (error) {
      update(requestId, { error: error as ApiError });
    } finally {
      setBusy(null);
    }
  }, [requestId, update]);

  // Follows the real state of the request, whoever pays the invoice.
  useEffect(() => {
    if (!requestId || !status || FINISHED.includes(status)) return;
    let active = true;
    const timer = window.setInterval(() => {
      getJson<PaymentView>(`/api/payments/${requestId}`).then(
        (payment) => active && update(requestId, { payment }),
        () => {},
      );
    }, 400);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [requestId, status, update]);

  // Once the merchant has verified the payment, the same request returns the result.
  const path = exchange?.path;
  const body = exchange?.body;
  const collect = useCallback(async () => {
    if (!requestId || path === undefined || body === undefined) return;
    try {
      const reply = await callApi(path, body, requestId);
      if (reply.status !== 200) return;
      const payment = await getJson<PaymentView>(`/api/payments/${requestId}`);
      update(requestId, { httpStatus: 200, paid: reply.paid, payment, error: null });
    } catch (error) {
      update(requestId, { error: error as ApiError });
    }
  }, [requestId, path, body, update]);
  const shouldCollect = Boolean(exchange?.payment?.paid && !exchange.paid);
  useEffect(() => {
    if (!shouldCollect) return;
    const timer = window.setTimeout(() => void collect(), 0);
    return () => window.clearTimeout(timer);
  }, [shouldCollect, collect]);

  const reset = useCallback(() => setExchange(null), []);
  return { exchange, busy, send, pay, collect, reset };
}
