import { cpSync, copyFileSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const outputDirectory = join(projectRoot, ".site-build");

rmSync(outputDirectory, { recursive: true, force: true });
mkdirSync(outputDirectory, { recursive: true });

copyFileSync(join(projectRoot, "index.html"), join(outputDirectory, "index.html"));

for (const directory of ["css", "images", "js"]) {
  cpSync(join(projectRoot, directory), join(outputDirectory, directory), { recursive: true });
}

cpSync(join(projectRoot, "worker", "data"), join(outputDirectory, "data"), { recursive: true });
