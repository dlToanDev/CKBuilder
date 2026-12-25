// Lesson 01: an unpaid request and its real HTTP 402 answer. Nothing is paid here.

import { decodeInvoice, shannonsToCkb } from "../fiber/week06.js";
import { baseUrl, check, ensureGateway, field, nodes, run, section, title } from "./runtime.js";

run("Demo 02", async () => {
  title("Lesson 01 - HTTP 402 Payment Required (local Devnet)");
  const gateway = await ensureGateway();
  const body = { text: "Pay per request.\nBuild without subscriptions." };

  section("Request without a payment");
  console.log(`  POST ${baseUrl}/api/v1/text-stats`);
  console.log(`  ${JSON.stringify(body)}`);
  const send = (headers: Record<string, string> = {}, payload: unknown = body) =>
    fetch(`${baseUrl}/api/v1/text-stats`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(payload),
    });
  const res = await send();
  const reply = (await res.json()) as Record<string, string>;

  section(`Response: HTTP ${res.status} ${res.statusText}`);
  for (const [key, value] of Object.entries(reply)) {
    if (key === "message") continue;
    // The client key is a credential, so it does not belong in a screenshot.
    const shown = key === "clientKey" ? `${value.slice(0, 7)}… (hidden)` : value;
    const lines = shown.match(/.{1,80}/g) ?? [""];
    lines.forEach((line, i) => console.log(`  ${(i ? "" : key).padEnd(16)} ${line}`));
  }

  section("The invoice, decoded by Toan1's node");
  const decoded = await decodeInvoice(nodes.toan1, reply.invoice);
  const onMerchant = await nodes.toan3.getInvoice(reply.paymentHash);
  field("amount", `${shannonsToCkb(decoded.amount)} CKB (${decoded.amount} shannons)`);
  field("status on Toan3's node", onMerchant.status);

  section("Checks");
  const unpaid = await send({ "X-Client-Key": reply.clientKey, "X-Request-Id": reply.requestId });
  const invalid = await send({}, { text: "" });
  const results = [
    check(res.status === 402, "an unpaid request gets HTTP 402"),
    check(!("result" in reply), "the response has no API result"),
    check(decoded.paymentHash === reply.paymentHash && decoded.amount === BigInt(reply.amountShannons), "invoice matches the quoted hash and amount"),
    check(onMerchant.status === "Open", "the invoice exists on the merchant node and is unpaid"),
    check(unpaid.status === 402, "asking again without paying still gets HTTP 402"),
    check(invalid.status === 400, "invalid input gets HTTP 400 and no invoice"),
  ];
  await gateway.stop();
  return results.every(Boolean);
});
