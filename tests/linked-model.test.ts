import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchLinkedGLB } from "../apps/web/src/linked-model";

const base = "https://eric-schecter.github.io/nova-editor/";
const sample = base + "examples/DamagedHelmet.glb";

test("demo, custom and signed links download directly and report progress", async t => {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    urls.push(url.href);
    return new Response("model", { headers: { "content-length": "5" } });
  });
  const links = ["examples/DamagedHelmet.glb", sample + "?signature=test", "https://example.org/DamagedHelmet.glb"];
  for (const link of links) {
    const progress: number[] = [];
    await fetchLinkedGLB(link, base, percent => progress.push(percent));
    assert.equal(progress.at(-1), 100);
  }
  assert.deepEqual(urls, links.map(link => new URL(link, base).href));
});
