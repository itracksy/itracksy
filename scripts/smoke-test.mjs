// Opens the packaged app and waits for its window. Version 1.0.294 passed every other check
// and still could not open, because development builds skip code that packaged builds run.
// Usage: node scripts/smoke-test.mjs [path to the app's executable]
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The first start of the Intel app on an Apple silicon build machine is slow: Rosetta translates it first.
const TIMEOUT_MS = 240_000;
const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));

function findExecutable() {
  const inside = {
    darwin: "itracksy.app/Contents/MacOS/itracksy",
    win32: "itracksy.exe",
    linux: "itracksy",
  }[process.platform];
  const folder = fs
    .readdirSync("out")
    .find((name) => name.startsWith(`itracksy-${process.platform}-`));
  if (!folder) throw new Error("No packaged app in out/. Run npm run package first.");
  return path.resolve("out", folder, inside);
}

const executable = process.argv[2] ?? findExecutable();
const userData = fs.mkdtempSync(path.join(os.tmpdir(), "itracksy-smoke-"));
const port = 9300 + Math.floor(Math.random() * 500);
let output = "";
const app = spawn(
  executable,
  [
    `--user-data-dir=${userData}`,
    `--remote-debugging-port=${port}`,
    ...(process.platform === "linux" ? ["--no-sandbox"] : []),
  ],
  { env: { ...process.env, NODE_ENV: "production", CI: "e2e" } }
);
app.stdout.on("data", (data) => (output += data));
app.stderr.on("data", (data) => (output += data));

async function readWindow() {
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const page = pages.find((item) => item.type === "page" && item.url.includes("main_window"));
  if (!page) return "";
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  const expression = "document.body.innerText";
  try {
    return await new Promise((resolve, reject) => {
      socket.onerror = reject;
      socket.onopen = () =>
        socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression } }));
      socket.onmessage = ({ data }) => resolve(JSON.parse(data).result?.result?.value ?? "");
    });
  } finally {
    socket.close();
  }
}

let text = "";
const end = Date.now() + TIMEOUT_MS;
while (Date.now() < end && !text.includes("Start Focus")) {
  await new Promise((resolve) => setTimeout(resolve, 1000));
  text = await readWindow().catch(() => "");
}
app.kill();

if (!text.includes("Start Focus")) {
  console.error(`iTracksy ${version} did not open within ${TIMEOUT_MS / 1000} seconds.\n${output}`);
  process.exit(1);
}
const seconds = Math.round((TIMEOUT_MS - (end - Date.now())) / 1000);
console.log(
  `iTracksy ${version} opened on ${process.platform} ${process.arch} after ${seconds} seconds.`
);
process.exit(0);
