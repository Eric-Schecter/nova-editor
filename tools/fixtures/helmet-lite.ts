// Optional Pages sample. Run with node --import tsx tools/fixtures/helmet-lite.ts
// after placing the original Khronos DamagedHelmet.glb in public/examples.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { readGLB, writeGLB } from "../../packages/asset-system/index";

const dir = "apps/web/public/examples/";
const doc = readGLB(readFileSync(dir + "DamagedHelmet.glb"));
const views = doc.json.bufferViews;
const textures = new Set(doc.json.images.map((image: any) => image.bufferView));
const chunks: Uint8Array[] = [];
let offset = 0;
for (const [index, view] of views.entries()) {
  const start = view.byteOffset ?? 0;
  let data = doc.bin.subarray(start, start + view.byteLength);
  if (textures.has(index)) {
    data = execFileSync("ffmpeg", [
      "-loglevel", "error", "-i", "pipe:0", "-vf", "scale=512:512:flags=lanczos",
      "-q:v", "3", "-pix_fmt", "yuvj444p", "-f", "mjpeg", "pipe:1",
    ], { input: data });
  }
  view.byteOffset = offset;
  view.byteLength = data.length;
  const padding = (4 - data.length % 4) % 4;
  chunks.push(data, new Uint8Array(padding));
  offset += data.length + padding;
}
doc.bin = Buffer.concat(chunks);
doc.json.buffers[0].byteLength = offset;
writeFileSync(dir + "DamagedHelmet-Lite.glb", writeGLB(doc));
