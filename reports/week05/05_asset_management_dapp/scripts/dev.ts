// Starts the local dev wallet (127.0.0.1:5174) and Vite (127.0.0.1:5173) together.
import { spawn } from "node:child_process";

const procs = [
  spawn("npx", ["tsx", "server/devwallet.ts"], { stdio: "inherit" }),
  spawn("npx", ["vite", ...process.argv.slice(2)], { stdio: "inherit" }),
];
const stop = () => procs.forEach(p => p.kill("SIGTERM"));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
procs.forEach(p => p.on("exit", code => { if (code) { console.error(`child exited with ${code}`); stop(); process.exitCode = code; } }));
