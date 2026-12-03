/**
 * Run a package binary (e.g. `prisma`, `tsc`) with the current Node executable,
 * without going through a shell. Shell spawning (cmd.exe) is blocked on some
 * Windows machines, and npm's script shell may be Windows PowerShell 5.1.
 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const BIN_PACKAGES = { tsc: "typescript", tsserver: "typescript" };

function resolveBin(binName) {
  const pkgName = BIN_PACKAGES[binName] ?? binName;
  let pkgJsonPath;
  try {
    pkgJsonPath = require.resolve(`${pkgName}/package.json`, { paths: [process.cwd(), __dirname] });
  } catch {
    return null;
  }
  const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
  const rel = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.[binName];
  return rel ? path.join(path.dirname(pkgJsonPath), rel) : null;
}

function runNodeBin(args, env = process.env) {
  if (args[0] === "npx") args = args.slice(1).filter((a) => a !== "--yes" && a !== "-y");
  if (args.length === 0) return 0;

  const binPath = resolveBin(args[0]);
  const result = binPath
    ? spawnSync(process.execPath, [binPath, ...args.slice(1)], { stdio: "inherit", env })
    : spawnSync(args[0], args.slice(1), { stdio: "inherit", env });

  if (result.error) {
    console.error(`[run-node-bin] failed to run ${args[0]}:`, result.error.message);
    return 1;
  }
  return result.status ?? 1;
}

module.exports = { runNodeBin };
