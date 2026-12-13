const path = require("node:path");
const { spawn } = require("node:child_process");

const workspaceRoot = path.resolve(__dirname, "../..");
const backendRoot = path.join(workspaceRoot, "backend");
const frontendRoot = path.join(workspaceRoot, "frontend");
const viteCli = path.join(frontendRoot, "node_modules", "vite", "bin", "vite.js");

const services = [
    { name: "backend", args: ["--watch", "src/server.js"], cwd: backendRoot },
    { name: "frontend", args: [viteCli, "--host", "127.0.0.1"], cwd: frontendRoot },
];

const children = services.map(({ name, args, cwd }) => {
    const child = spawn(process.execPath, args, {
        cwd,
        stdio: "inherit",
        env: process.env,
    });

    child.on("error", (error) => {
        console.error(`[${name}] Failed to start: ${error.message}`);
        stopAll(1);
    });

    child.on("exit", (code) => {
        if (!stopping) {
            console.log(`[${name}] exited with code ${code ?? "unknown"}; stopping the other service.`);
            stopAll(code || 0);
        }
    });

    return child;
});

let stopping = false;

function stopAll(exitCode = 0) {
    if (stopping) return;
    stopping = true;
    for (const child of children) {
        if (child.exitCode == null && !child.killed) child.kill();
    }
    setTimeout(() => process.exit(exitCode), 300);
}

process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));

console.log("Starting ScriptVision frontend and backend. Press Ctrl+C to stop both.");
