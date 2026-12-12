import { mkdir, cp, rm, access, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { layout, stateRoot, cachePath } from "./paths.mjs";
import { readWebLock, verify, verifyWebDeployment } from "./verify.mjs";
import { withInstallLock, replaceInstall } from "./transaction.mjs";
import { cachedBytes } from "./download.mjs";
import { extract } from "./install.mjs";
export async function syncWeb(root = process.cwd()) {
  return withInstallLock(root, async () => {
    const lock = await verify(root, { deployment: false });
    const web = await readWebLock(root);
    try {
      await verifyWebDeployment(root, lock, web);
      return;
    } catch (e) {
      if (
        e.code !== "ENOENT" &&
        !e.message.startsWith("Web SDK deployment differs")
      )
        throw e;
    }
    const work = join(root, stateRoot, "transactions", randomUUID());
    await mkdir(work, { recursive: true });
    try {
      if (web) {
        const bytes = await cachedBytes(join(root, cachePath), web.url, web.sha256);
        const archive = join(work, "web-sdk.tgz");
        await writeFile(archive, bytes);
        await extract(archive, join(work, "extract"));
        const pkg = join(work, "extract/package");
        await cp(join(pkg, "src"), join(work, "new-0/src"), { recursive: true });
        await cp(join(pkg, "assets"), join(work, "new-0/generated"), { recursive: true });
        const inventoryRoot = join(work, "inventory");
        await cp(join(work, "new-0"), join(inventoryRoot, layout.webPublic), { recursive: true });
        await verifyWebDeployment(inventoryRoot, lock, web);
      } else {
        await cp(join(root, layout.web), join(work, "new-0"), { recursive: true });
      }
      await replaceInstall(root, work, { kind: "web" });
      await verifyWebDeployment(root, lock, web);
      console.log(web ? `Prepared Nova Web ${web.version}` : "Prepared web deployment from " + layout.web);
    } finally {
      try {
        await access(join(root, stateRoot, "install-state.json"));
      } catch (e) {
        if (e.code === "ENOENT")
          await rm(work, { recursive: true, force: true });
        else throw e;
      }
    }
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  syncWeb().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
