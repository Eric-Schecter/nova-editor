// Deterministic editor-only geometry. No runtime dependencies or project assets.
import { mkdir, writeFile, copyFile } from "node:fs/promises";
import { crc32, deflateSync } from "node:zlib";
const root = new URL("../../resources/viewport/", import.meta.url);
const webOnly = process.argv.includes("--web-only");
if (!webOnly) await mkdir(root, { recursive: true });
const manifest = [];
function box(vertices, lo, hi) {
  for (const [axis, sign] of [
    [0, -1],
    [0, 1],
    [1, -1],
    [1, 1],
    [2, -1],
    [2, 1],
  ]) {
    const u = (axis + 1) % 3,
      v = (axis + 2) % 3;
    const corners = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ].map(([a, b]) => {
      const p = [0, 0, 0];
      p[axis] = sign > 0 ? hi[axis] : lo[axis];
      p[u] = a ? hi[u] : lo[u];
      p[v] = b ? hi[v] : lo[v];
      return p;
    });
    const indices = sign > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const i of indices) {
      const n = [0, 0, 0];
      n[axis] = sign;
      vertices.push(...corners[i], ...n, 0, 0);
    }
  }
}
function helper(name, color, build, emission = 0.25) {
  const data = [];
  build(data);
  const min = [0, 1, 2].map((k) =>
    Math.min(...data.filter((_, i) => i % 8 === k)),
  );
  const max = [0, 1, 2].map((k) =>
    Math.max(...data.filter((_, i) => i % 8 === k)),
  );
  const scale = Math.max(...max.map((v, k) => v - min[k])) / 2;
  const center = max.map((v, k) => (v + min[k]) / 2);
  // Place normalized helpers below the axes, with clearance between grid and ground.
  if (name === "ground") center[1] = -0.030;
  if (name === "grid") center[1] = -0.012;
  const bin = Buffer.from(new Float32Array(data).buffer);
  const json = {
    asset: { version: "2.0", generator: "Nova Editor viewport helpers" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [
      {
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 },
            material: 0,
          },
        ],
      },
    ],
    materials: [
      {
        doubleSided: name !== "ground",
        ...(name === "ground" ? { alphaMode: "BLEND" } : {}),
        pbrMetallicRoughness: {
          baseColorFactor: [...color, name === "ground" ? 0.5 : 1],
          metallicFactor: 0,
          roughnessFactor: 1,
        },
        emissiveFactor: color.map((x) => x * emission),
      },
    ],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      {
        buffer: 0,
        byteOffset: 0,
        byteLength: bin.length,
        byteStride: 32,
        target: 34962,
      },
    ],
    accessors: [
      {
        bufferView: 0,
        byteOffset: 0,
        componentType: 5126,
        count: data.length / 8,
        type: "VEC3",
        min,
        max,
      },
      {
        bufferView: 0,
        byteOffset: 12,
        componentType: 5126,
        count: data.length / 8,
        type: "VEC3",
      },
      {
        bufferView: 0,
        byteOffset: 24,
        componentType: 5126,
        count: data.length / 8,
        type: "VEC2",
      },
    ],
  };
  return {
    json, bin,
    world: [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, ...center, 1],
  };
}
function glb(json, bin) {
  let j = Buffer.from(JSON.stringify(json));
  j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 32)]);
  const out = Buffer.alloc(12 + 8 + j.length + 8 + bin.length);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(j.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  j.copy(out, 20);
  out.writeUInt32LE(bin.length, 20 + j.length);
  out.writeUInt32LE(0x004e4942, 24 + j.length);
  bin.copy(out, 28 + j.length);
  return out;
}
async function asset(name, color, build, emission) {
  const { json, bin, world } = helper(name, color, build, emission);
  if (!webOnly) await writeFile(new URL(name + ".glb", root), glb(json, bin));
  manifest.push({ name, world });
}
await asset(
  "ground",
  [0.28, 0.28, 0.28],
  (v) => {
    for (const p of [
      [-20, -0.005, -20],
      [-20, -0.005, 20],
      [20, -0.005, 20],
      [-20, -0.005, -20],
      [20, -0.005, 20],
      [20, -0.005, -20],
    ])
      v.push(...p, 0, 1, 0, 0, 0);
  },
  0,
);
await asset("grid", [0.64, 0.67, 0.71], (v) => {
  for (let i = -20; i <= 20; i++) {
    if (i === 0) continue;
    const w = i % 5 === 0 ? 0.014 : 0.006;
    box(v, [-20, -0.004, i - w], [20, -0.002, i + w]);
    box(v, [i - w, -0.004, -20], [i + w, -0.002, 20]);
  }
});
const axisColors = [
  [0.68, 0.08, 0.1],
  [0.08, 0.48, 0.2],
  [0.08, 0.25, 0.72],
];
function addAxis(v, axis) {
  const lo = [-0.009, -0.009, -0.009],
    hi = [0.009, 0.009, 0.009];
  lo[axis] = axis === 1 ? -3 : -20;
  hi[axis] = axis === 1 ? 3 : 20;
  box(v, lo, hi);
}
for (const [axis, color] of axisColors.entries())
  await asset("axis-" + axis, color, (v) => addAxis(v, axis));
const web = new URL("../../apps/web/public/viewport/", import.meta.url);
await mkdir(web, { recursive: true });
if (!webOnly) {
  await writeFile(
    new URL("manifest.json", root),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  for (const file of ["manifest.json", ...manifest.map((x) => x.name + ".glb")])
    await copyFile(new URL(file, root), new URL(file, web));
}

// A single row of RGB swatches. Repeat each swatch to isolate linear filtering
// even when no model is loaded and Nova uses the smallest atlas tile.
function emissionPNG() {
  function chunk(type, bytes) {
    const out = Buffer.alloc(12 + bytes.length);
    out.writeUInt32BE(bytes.length);
    out.write(type, 4);
    bytes.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
    return out;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(axisColors.length * 4);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 2;
  const row = [0]; // PNG filter None
  for (const color of axisColors) {
    const rgb = color.map(x => Math.round((1.055 * x ** (1 / 2.4) - 0.055) * 255));
    for (let i = 0; i < 4; ++i) row.push(...rgb);
  }
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.from(row))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// Nova Web allocates one full atlas tile per material. All three opaque axes
// share a material, separate from the translucent ground for correct depth.
const colors = [];
const { json, bin, world } = helper("axes", [1, 1, 1], (v) => {
  for (const [axis, color] of axisColors.entries()) {
    const start = v.length;
    addAxis(v, axis);
    for (let i = start; i < v.length; i += 8) {
      colors.push(...color);
      v[i + 6] = (axis + 0.5) / axisColors.length;
      v[i + 7] = 0.5;
    }
  }
});
const rgb = Buffer.from(new Float32Array(colors).buffer);
const png = emissionPNG();
json.bufferViews.push(
  { buffer: 0, byteOffset: bin.length, byteLength: rgb.length, target: 34962 },
  { buffer: 0, byteOffset: bin.length + rgb.length, byteLength: png.length },
);
json.accessors.push({ bufferView: 1, componentType: 5126, count: colors.length / 3, type: "VEC3" });
json.meshes[0].primitives[0].attributes.COLOR_0 = 3;
json.images = [{ bufferView: 2, mimeType: "image/png" }];
json.textures = [{ source: 0 }];
json.materials[0].emissiveTexture = { index: 0 };
json.buffers[0].byteLength = bin.length + rgb.length + png.length;
const padded = Buffer.concat([bin, rgb, png, Buffer.alloc((4 - png.length % 4) % 4)]);
await writeFile(new URL("axes.glb", web), glb(json, padded));
const webManifest = manifest.filter(({ name }) => !name.startsWith("axis-"));
webManifest.push({ name: "axes", world });
await writeFile(new URL("manifest-web.json", web), JSON.stringify(webManifest, null, 2) + "\n");
