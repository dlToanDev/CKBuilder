// Wires the week06 devnet into a line: Alice (node0) -> Bob (node1) -> Charlie (node2).
// Safe to run again: existing peers and ready channels are reused, nothing is closed.
//
// Each channel is funded only by the opener, so all liquidity starts on the opener's
// side. That gives Alice outbound liquidity towards Bob and Bob outbound liquidity
// towards Charlie, which is exactly the direction an Alice -> Charlie payment needs.

import { formatCkb, ckbToShannons } from "../shared/amounts.js";
import { config, devnetNodes, shortKey, type NamedNode } from "../shared/config.js";
import { findChannelWith, sleep } from "../shared/fiber.js";
import { JsonRpcClient } from "../shared/rpc.js";
import { check, field, section, title } from "../shared/print.js";

const CHANNEL_FUNDING = ckbToShannons("2000");
const MAX_WAIT_MS = 180_000;

const ckb = new JsonRpcClient(config.ckbRpc, config.rpcTimeoutMs);
const mineBlock = () => ckb.call<string>("generate_block");

async function ensurePeer(from: NamedNode, to: NamedNode, toPubkey: string, toAddress: string) {
  const peers = await from.client.listPeers();
  if (peers.some((p) => p.pubkey === toPubkey)) {
    field(`${from.name} -> ${to.name}`, "already connected");
    return;
  }
  await from.client.connectPeer(toAddress);
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if ((await from.client.listPeers()).some((p) => p.pubkey === toPubkey)) {
      field(`${from.name} -> ${to.name}`, "connected");
      return;
    }
    await sleep(500);
  }
  throw new Error(`${from.name} could not connect to ${to.name} at ${toAddress}`);
}

async function ensureChannel(from: NamedNode, to: NamedNode, toPubkey: string) {
  const channels = await from.client.listChannels(toPubkey);
  if (findChannelWith(channels, toPubkey)) {
    field(`${from.name} -> ${to.name}`, "ChannelReady already exists");
    return;
  }
  if (channels.length > 0) {
    field(`${from.name} -> ${to.name}`, `pending (${channels[0].state.state_name}), waiting`);
    return;
  }
  const { temporary_channel_id } = await from.client.openChannel(toPubkey, CHANNEL_FUNDING);
  field(`${from.name} -> ${to.name}`, `open_channel sent, funding ${formatCkb(CHANNEL_FUNDING)} (${temporary_channel_id.slice(0, 12)}…)`);
}

/** Mines blocks until `done()` is true. fnn needs on-chain confirmations for funding txs. */
async function mineUntil(label: string, done: () => Promise<boolean>) {
  const deadline = Date.now() + MAX_WAIT_MS;
  let blocks = 0;
  while (!(await done())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for: ${label}`);
    await mineBlock();
    blocks++;
    await sleep(1000);
  }
  field(label.slice(0, 26), `done (${blocks} blocks mined)`);
}

async function main() {
  title("Week 06 network setup: Alice -> Bob -> Charlie");
  const { alice, bob, charlie } = devnetNodes();
  const [aliceInfo, bobInfo, charlieInfo] = await Promise.all(
    [alice, bob, charlie].map((n) => n.client.nodeInfo()),
  );
  field("Alice", `${alice.client.url}  ${shortKey(aliceInfo.pubkey)}`);
  field("Bob", `${bob.client.url}  ${shortKey(bobInfo.pubkey)}`);
  field("Charlie", `${charlie.client.url}  ${shortKey(charlieInfo.pubkey)}`);
  field("fnn version", aliceInfo.version);

  section("Peers");
  await ensurePeer(alice, bob, bobInfo.pubkey, bobInfo.addresses[0]);
  await ensurePeer(bob, charlie, charlieInfo.pubkey, charlieInfo.addresses[0]);

  // Channels are opened one at a time. The acceptor also puts a small reserve into the
  // funding transaction, and a devnet wallet is a single large cell, so Bob cannot take
  // part in two funding transactions at the same moment ("capacity not enough").
  section("Channels");
  await ensureChannel(alice, bob, bobInfo.pubkey);
  await mineUntil("Alice-Bob ready", async () =>
    Boolean(findChannelWith(await alice.client.listChannels(bobInfo.pubkey), bobInfo.pubkey)),
  );
  await ensureChannel(bob, charlie, charlieInfo.pubkey);
  await mineUntil("Bob-Charlie ready", async () =>
    Boolean(findChannelWith(await bob.client.listChannels(charlieInfo.pubkey), charlieInfo.pubkey)),
  );

  // Lesson 04 disables Bob's channel to Charlie for a moment. If that demo was killed in
  // between, the channel stays disabled, so make sure both senders have their channel enabled.
  for (const [node, peerKey] of [[alice, bobInfo.pubkey], [bob, charlieInfo.pubkey]] as const) {
    const channel = findChannelWith(await node.client.listChannels(peerKey), peerKey);
    if (channel && !channel.enabled) {
      await node.client.updateChannel(channel.channel_id, { enabled: true });
      field(`${node.name} channel`, "was disabled, re-enabled");
    }
  }

  // Alice only learns about the Bob <-> Charlie channel through gossip, after the
  // channel announcement is verified against the confirmed funding transaction.
  const aliceSeesGraph = async () => (await alice.client.graphChannels()).length >= 2;
  await mineUntil("Alice graph has 2 channels", aliceSeesGraph);

  section("Checks");
  const direct = await alice.client.listChannels(charlieInfo.pubkey);
  check(direct.length === 0, "no direct Alice <-> Charlie channel");
  const probe = await alice.client
    .sendPayment({ targetPubkey: charlieInfo.pubkey, amount: ckbToShannons("10"), keysend: true, dryRun: true })
    .then(() => true, (e: Error) => (console.log(`  ${e.message}`), false));
  check(probe, "route probe (dry_run) Alice -> Charlie for 10 CKB finds a route");
  console.log("\nNetwork ready. Next: npm run demo:01");
}

main().catch((error) => {
  console.error(`\nSetup failed: ${error.message}`);
  process.exit(1);
});
