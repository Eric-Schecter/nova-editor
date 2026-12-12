import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchLinkedGLB } from "../apps/web/src/linked-model";

const base = "https://eric-schecter.github.io/nova-editor/";
const sample = base + "examples/DamagedHelmet.glb";

test("the public demo falls back to Pages on corrupt mirror bytes", async t => {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: URL | string) => {
    urls.push(String(url));
    return new Response(urls.length === 1 ? "corrupt" : "original");
  });
  const file = await fetchLinkedGLB(sample, base);
  assert.equal(await file.text(), "original");
  assert.equal(file.name, "DamagedHelmet.glb");
  assert.equal(urls.length, 2);
  assert.equal(new URL(urls[0]).hostname, "raw.githubusercontent.com");
  assert.equal(urls[1], sample);
});

test("custom and signed links bypass the mirror and report progress", async t => {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    urls.push(url.href);
    return new Response("model", { headers: { "content-length": "5" } });
  });
  const links = [sample + "?signature=test", "https://example.org/DamagedHelmet.glb"];
  for (const link of links) {
    const progress: number[] = [];
    await fetchLinkedGLB(link, base, percent => progress.push(percent));
    assert.equal(progress.at(-1), 100);
  }
  assert.deepEqual(urls, links);
});
