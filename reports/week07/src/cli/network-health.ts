// Lesson 01: nodes, channels, topology and gateway health. Exits with 1 if a check fails.
// Without a running gateway the nodes are still checked: `--nodes-only`.

import { readNetworkStatus, type NetworkStatus } from "../fiber/network-status.js";
import { formatCkb } from "../fiber/week06.js";
import { baseUrl, check, ensureGateway, field, getJson, nodes, run, section, table, title } from "./runtime.js";

interface Health {
  status: string;
  version: string;
  uptimeSeconds: number;
  checks: { database: boolean; merchantNode: boolean };
}

run("Network health", async () => {
  const nodesOnly = process.argv.includes("--nodes-only");
  title("Lesson 01 - API gateway and Fiber infrastructure (local Devnet)");
  const gateway = nodesOnly ? null : await ensureGateway();
  const net: NetworkStatus = await readNetworkStatus(nodes);

  section("Fiber nodes (live RPC)");
  table(
    ["Node", "Role", "Status", "Version", "Peers", "Latency", "Public key"],
    net.nodes.map((n) => [
      n.name,
      n.role,
      n.online ? "ONLINE" : `OFFLINE (${n.error})`,
      n.version ?? "-",
      String(n.peers ?? "-"),
      n.latencyMs === null ? "-" : `${n.latencyMs} ms`,
      n.pubkey ? `${n.pubkey.slice(0, 10)}…${n.pubkey.slice(-6)}` : "-",
    ]),
  );
  field("CKB node", net.ckb.online ? `ONLINE, tip block ${net.ckb.tipBlock}` : `OFFLINE (${net.ckb.error})`);

  section("Payment channels");
  table(
    ["Channel", "State", "Direction", "Can send", "Fee rate"],
    net.channels.flatMap((c) =>
      c.sides.length
        ? c.sides.map((s, i) => [
            i ? "" : c.nodes.join("-"),
            i ? "" : (c.state ?? "unknown"),
            `${s.from} -> ${s.to}`,
            formatCkb(BigInt(s.outboundShannons)),
            `${s.feeRatePpm} ppm`,
          ])
        : [[c.nodes.join("-"), c.state ?? "unknown", "-", "-", "-"]],
    ),
  );

  section("Topology");
  const [ab, bc] = net.channels.map((c) => (c.ready ? "======" : "--??--"));
  console.log(`\n    [ Toan1 ] ${ab} [ Toan2 ] ${bc} [ Toan3 ]`);
  console.log("    consumer         router        API provider\n");

  section("Checks");
  const results = [
    check(net.nodes.every((n) => n.online), "all three Fiber nodes answer"),
    check(net.ckb.online, "CKB node answers"),
    ...net.channels.map((c) => check(c.ready, `${c.nodes.join("-")} channel is ready and enabled on both sides`)),
    check(net.directToan1Toan3Channel === false, "no direct Toan1-Toan3 channel"),
  ];
  if (gateway) {
    const { status, body } = await getJson<Health>("/health");
    results.push(check(status === 200 && body.status === "ok", `gateway ${baseUrl}/health: HTTP ${status}, status "${body.status}"`));
    results.push(check(body.checks.database, "gateway database is healthy"));
    const catalog = await getJson<{ apis: { name: string; priceCkb: string }[] }>("/api/catalog");
    results.push(check(catalog.body.apis.length === 4, `catalog: ${catalog.body.apis.map((a) => `${a.name} ${a.priceCkb}`).join(", ")} CKB`));
    await gateway.stop();
  }
  const failed = results.filter((ok) => !ok).length;
  console.log(failed ? `\n  ${failed} check(s) FAILED. See README.md, "Start the Devnet".` : "\n  Everything is ready.");
  return failed === 0;
});
