// Fiber Checkout Playground - browser side. Talks only to the local backend API.

const $ = (id) => document.getElementById(id);
let currentOrder = null;

async function api(method, path, body) {
  const response = await fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

function showMessage(text, isError = false) {
  $("message").textContent = text;
  $("message").className = isError ? "message error" : "message";
}

const STATUS_TEXT = {
  CREATED: "Created",
  AWAITING_PAYMENT: "Awaiting Payment",
  PAID: "PAID",
  EXPIRED: "Invoice expired (create a new order)",
  CANCELLED: "Cancelled",
};

function render(order) {
  currentOrder = order;
  const paid = order.status === "PAID";
  $("checkout").hidden = paid;
  $("paid").hidden = !paid;

  if (paid) {
    $("paid-order-id").textContent = order.id;
    $("paid-product").textContent = order.productName;
    $("paid-hash").textContent = order.paymentHash;
    $("paid-amount").textContent = `${order.amountCkb} CKB`;
    $("paid-network").textContent = order.network;
    $("paid-at").textContent = order.paidAt;
    $("paid-invoice-status").textContent = order.invoiceStatus || "Paid";
    return;
  }

  $("order-id").textContent = order.id;
  $("order-status").textContent = STATUS_TEXT[order.status] || order.status;
  $("payment-hash").textContent = order.paymentHash || "-";
  $("invoice-expires").textContent = order.invoiceExpiresAt ? new Date(order.invoiceExpiresAt).toLocaleString() : "-";
  $("invoice").value = order.invoice || "";
  $("qr").src = order.invoice ? `/api/orders/${order.id}/qr.svg?h=${order.paymentHash}` : "";
  $("check-payment").disabled = order.status !== "AWAITING_PAYMENT";
  $("devnet-pay").disabled = order.status !== "AWAITING_PAYMENT";
}

async function loadProduct() {
  const product = await api("GET", "/api/product");
  $("product-name").textContent = product.name;
  $("product-price").textContent = `${product.priceCkb} CKB`;
  $("devnet-pay-box").hidden = !product.devnetPayer;
  $("create-order").disabled = false;
  $("create-order").dataset.productId = product.id;
}

async function run(button, action) {
  button.disabled = true;
  try {
    await action();
  } catch (error) {
    showMessage(error.message, true);
  } finally {
    if (currentOrder?.status !== "PAID") button.disabled = false;
  }
}

async function checkPayment() {
  const result = await api("POST", `/api/orders/${currentOrder.id}/verify`);
  render(result);
  showMessage(result.status === "PAID" ? "Payment verified by the merchant node." : `Invoice status on merchant node: ${result.invoiceStatus}`);
}

$("create-order").addEventListener("click", (e) =>
  run(e.target, async () => {
    showMessage("Creating order and invoice…");
    render(await api("POST", "/api/orders", { productId: e.target.dataset.productId }));
    $("checkout").hidden = false;
    showMessage("Order created. Pay the invoice, then press Check Payment.");
  }),
);

$("copy-invoice").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("invoice").value);
    $("copy-result").textContent = "Copied";
  } catch {
    $("invoice").select();
    $("copy-result").textContent = "Select the text and copy it manually";
  }
});

$("check-payment").addEventListener("click", (e) => run(e.target, checkPayment));

$("devnet-pay").addEventListener("click", (e) =>
  run(e.target, async () => {
    showMessage("Alice's devnet node is paying the invoice…");
    const result = await api("POST", `/api/orders/${currentOrder.id}/devnet-pay`);
    if (result.outcome === "FAILED") throw new Error(`Devnet payment failed: ${result.detail}`);
    showMessage(`Devnet payment: ${result.outcome}. Checking with the merchant node…`);
    await checkPayment();
  }),
);

$("new-order").addEventListener("click", () => {
  currentOrder = null;
  $("paid").hidden = true;
  $("checkout").hidden = true;
  showMessage("");
});

loadProduct().catch((error) => showMessage(`Backend not reachable: ${error.message}`, true));
