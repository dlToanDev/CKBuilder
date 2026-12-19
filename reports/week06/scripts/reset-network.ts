// Rebuilds the isolated week06 devnet from scratch with Fiber Forge:
//   stop -> remove fnn data -> destroy <FIBER_FORGE_NETWORK_NAME> -> up --nodes 3 -> setup-network.ts
// Only the network with that exact name is touched. Without --yes it only explains itself.
//
// fnn runs as root inside its container, so each node's `fiber/` data directory is
// root-owned and Fiber Forge's `destroy` cannot delete it as a normal user (EACCES).
// We delete those directories from inside a throwaway container of the same fnn image.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { config, WEEK06_DIR } from "../shared/config.js";

const cli = join(config.fiberForgeDir, "packages/cli/dist/index.js");
const name = config.fiberForgeNetworkName;

function run(args: string[], cwd = config.fiberForgeDir, allowFailure = false) {
  console.log(`\n$ ${args.join(" ")}`);
  const result = spawnSync(args[0], args.slice(1), { cwd, stdio: "inherit" });
  if (result.status !== 0 && !allowFailure) throw new Error(`command failed: ${args.join(" ")}`);
}

function findNetwork() {
  const file = join(homedir(), ".fiber-forge", "networks.json");
  if (!existsSync(file)) return undefined;
  const store = JSON.parse(readFileSync(file, "utf8")) as {
    networks: { id: string; name: string; dir: string; fnnImage: string; ckbRpcHostPort: number; nodes: { rpcHostPort: number }[] }[];
  };
  return store.networks.find((n) => n.name === name);
}

if (!existsSync(cli)) throw new Error(`Fiber Forge CLI not found at ${cli}. Build it with: cd ${config.fiberForgeDir} && npm install && npm run build`);

const existing = findNetwork();
if (!process.argv.includes("--yes")) {
  console.log(`This will ${existing ? `DESTROY Fiber Forge network "${name}" (${existing.id}) and ` : ""}create a fresh 3-node network "${name}".`);
  console.log("All channels, payments and invoices of that devnet are lost. Other networks are not touched.");
  console.log("Run again with:  npm run network:reset -- --yes");
  process.exit(0);
}

if (existing) {
  // May fail if the containers are already gone (e.g. an earlier interrupted reset); that is fine.
  run(["node", cli, "stop", existing.id], config.fiberForgeDir, true);
  const nodesDir = join(existing.dir, "nodes");
  run(["docker", "run", "--rm", "--entrypoint", "sh", "-v", `${nodesDir}:/nodes`, existing.fnnImage, "-c", "rm -rf /nodes/*/fiber"]);
  run(["node", cli, "destroy", existing.id]);
}
run(["node", cli, "up", "--name", name, "--nodes", "3", "--no-ui"]);

const created = findNetwork();
const ports = created ? [created.ckbRpcHostPort, ...created.nodes.map((n) => n.rpcHostPort)] : [];
const expected = [config.ckbRpc, config.aliceRpc, config.bobRpc, config.charlieRpc].map((u) => Number(new URL(u).port));
if (ports.join() !== expected.join()) {
  console.log(`\nWARNING: the new network uses ports ${ports.join(", ")} but .env expects ${expected.join(", ")}.`);
  console.log("Update FIBER_*_RPC and CKB_RPC in week06/.env, then run: npm run network:setup");
  process.exit(1);
}
run(["npx", "tsx", "scripts/setup-network.ts"], WEEK06_DIR);
