// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Test helper, loaded before a script with `node --import`: ends the script with exit code 99 as soon as it does work,
// which is to request a page, start a program, listen on a port or open a file in docs/. cli.test.mjs uses it to prove
// that --help only prints the usage, without a clock: on a busy machine Node alone can need seconds to start.
import cp from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import { syncBuiltinESMExports } from "node:module";

const stop = (what) => {
  fs.writeSync(2, `did its work: ${what}\n`);
  process.exit(99);
};

for (const name of ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"]) cp[name] = () => stop(name);
for (const name of ["readFileSync", "writeFileSync", "readFile", "createReadStream"]) {
  const real = fs[name];
  fs[name] = (path, ...rest) => (/[\\/]docs[\\/]/.test(String(path)) ? stop(`${name} ${path}`) : real(path, ...rest));
}
net.Server.prototype.listen = () => stop("listen");
globalThis.fetch = () => stop("fetch");
syncBuiltinESMExports();
