import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultGeometry, makePrimitive, readGLB, writeGLB, type GLB } from "../packages/asset-system/index";
import { simplifyGLB } from "../packages/asset-system/simplify-glb";
import { exportGLB } from "../packages/asset-system/export-glb";
import { emptyScene, identity } from "../packages/scene-schema/index";

function grid(interleaved = false) {
  const plane = defaultGeometry("plane");
  plane.parameters.widthSegments = plane.parameters.depthSegments = 8;
  const doc = readGLB(makePrimitive(plane));
  if (interleaved) return doc;
  const { accessors, bufferViews } = doc.json;
  const streams = [12, 12, 8].map((width, id) =>
    Buffer.concat(Array.from({ length: accessors[id].count }, (_, i) => row(doc, id, i, width))));
  doc.bin = new Uint8Array();
  bufferViews.length = 0;
  streams.forEach((data, id) => {
    accessors[id].bufferView = append(doc, data);
    delete accessors[id].byteOffset;
  });
  return doc;
}

function append(doc: GLB, data: Uint8Array, stride?: number) {
  const byteOffset = (doc.bin.length + 3) & ~3;
  const bin = new Uint8Array(byteOffset + data.length);
  bin.set(doc.bin);
  bin.set(data, byteOffset);
  doc.bin = bin;
  doc.json.buffers[0].byteLength = bin.length;
  return doc.json.bufferViews.push({ buffer: 0, byteOffset, byteLength: data.length, byteStride: stride }) - 1;
}

function view(doc: GLB, id: number) {
  const { byteOffset = 0, byteLength } = doc.json.bufferViews[id];
  return doc.bin.subarray(byteOffset, byteOffset + byteLength);
}

function row(doc: GLB, id: number, vertex: number, width: number) {
  const a = doc.json.accessors[id];
  const stride = doc.json.bufferViews[a.bufferView].byteStride ?? width;
  const start = (a.byteOffset ?? 0) + vertex * stride;
  return view(doc, a.bufferView).subarray(start, start + width);
}

test("optimizing an export keeps the selected hierarchy, transforms and shared instances", async () => {
  const scene = emptyScene(), plane = writeGLB(grid(true));
  scene.assets = {
    plane: { path: "assets/plane.glb", sourceSpace: true },
    other: { path: "assets/other.glb", sourceSpace: true },
  };
  scene.nodes = [
    { id: "parent", parentId: null, name: "Group", transform: { ...identity(), position: [4, 2, 1] } },
    { id: "a", parentId: "parent", name: "A", transform: identity(), assetId: "plane" },
    { id: "b", parentId: "parent", name: "B", transform: { ...identity(), position: [2, 0, 0] }, assetId: "plane" },
    { id: "c", parentId: null, name: "C", transform: identity(), assetId: "other" },
  ];
  const snapshot = structuredClone(scene);
  for (const selection of [["parent"], undefined]) {
    const raw = exportGLB(scene, () => plane, selection);
    const optimized = await simplifyGLB(raw, 50);
    const out = readGLB(optimized.bytes).json;
    assert.equal(optimized.beforeTriangles, selection ? 128 : 256);
    assert.ok(optimized.afterTriangles < optimized.beforeTriangles);
    assert.equal(out.meshes.length, selection ? 1 : 2);
    assert.deepEqual(out.nodes, readGLB(raw).json.nodes);
    assert.deepEqual(scene, snapshot);
  }
});

test("100% welds identical interleaved vertices without changing corners, winding or color seams", async () => {
  const doc = grid(true), j = doc.json;
  const count = j.accessors[0].count;
  const rgb = new Uint8Array(count * 4).fill(128);
  rgb[0] = 255; // Vertices 0 and 3 have identical positions, normals and UVs.
  j.meshes[0].primitives[0].attributes.COLOR_0 = j.accessors.push({
    bufferView: append(doc, rgb, 4), componentType: 5121, normalized: true, type: "VEC3", count,
  }) - 1;
  const src = writeGLB(doc), original = src.slice();
  const result = await simplifyGLB(src, 100);
  assert.deepEqual(src, original);
  assert.equal(result.beforeTriangles, 128);
  assert.equal(result.afterTriangles, 128);
  assert.ok(result.bytes.length < src.length);
  const out = readGLB(result.bytes), a = out.json.accessors;
  assert.equal(a[0].count, 9 * 9 + 1);
  assert.equal(a[3].normalized, true);
  assert.equal(out.json.bufferViews[a[3].bufferView].byteStride, 4);
  const index = out.json.meshes[0].primitives[0].indices;
  assert.equal(a[index].componentType, 5123);
  for (let k = 0; k < count; k++) {
    const vertex = Buffer.from(row(out, index, k, 2)).readUInt16LE();
    assert.ok(vertex < a[0].count);
    for (const [id, width] of [12, 12, 8, 3].entries())
      assert.deepEqual(row(out, id, vertex, width), row(doc, id, k, width));
  }
});

test("reducing an indexed grid keeps embedded images and animation data intact after repacking", async () => {
  const doc = readGLB((await simplifyGLB(writeGLB(grid()), 100)).bytes), j = doc.json;
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4GQAAAAASUVORK5CYII=", "base64");
  j.images = [{ bufferView: append(doc, png), mimeType: "image/png" }];
  j.textures = [{ source: 0 }];
  j.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 };
  const keys = new Uint8Array(new Float32Array([0, 1, 0, 0, 0, 1, 0, 0]).buffer);
  const track = { bufferView: append(doc, keys), componentType: 5126, count: 2 };
  const input = j.accessors.push({ ...track, type: "SCALAR", min: [0], max: [1] }) - 1;
  const output = j.accessors.push({ ...track, type: "VEC3", byteOffset: 8 }) - 1;
  j.animations = [{ samplers: [{ input, output }], channels: [{ sampler: 0, target: { node: 0, path: "translation" } }] }];
  const src = writeGLB(doc);
  for (const percent of [75, 50, 25]) {
    const result = await simplifyGLB(src, percent), out = readGLB(result.bytes);
    assert.equal(result.beforeTriangles, 128);
    assert.equal(result.afterTriangles, 128 * percent / 100); // All targets are attainable on this plane.
    assert.ok(result.bytes.length < src.length);
    const index = out.json.meshes[0].primitives[0].indices;
    assert.equal(out.json.accessors[index].count, result.afterTriangles * 3);
    assert.deepEqual(out.json.accessors[0].min, [-1, 0, -1]);
    assert.deepEqual(out.json.accessors[0].max, [1, 0, 1]);
    for (const key of ["nodes", "materials", "textures", "animations", "extras"])
      assert.deepEqual(out.json[key], j[key]);
    assert.deepEqual(view(out, out.json.images[0].bufferView), new Uint8Array(png));
    assert.deepEqual(view(out, out.json.accessors[input].bufferView), keys);
    assert.deepEqual(out.json.accessors[output], {
      ...j.accessors[output], bufferView: out.json.accessors[input].bufferView,
    });
  }
});

test("morphs, skinned meshes, sail ranges and shared accessors retain vertex numbering", async () => {
  for (const kind of ["morph", "skin", "ranges", "shared"]) {
    const doc = grid(), j = doc.json, p = j.meshes[0].primitives[0];
    if (kind === "morph") {
      const deltas = new Uint8Array(12 * j.accessors[0].count);
      const position = j.accessors.push({
        ...j.accessors[0], bufferView: append(doc, deltas), min: [0, 0, 0], max: [0, 0, 0],
      }) - 1;
      p.targets = [{ POSITION: position }];
    } else if (kind === "skin") {
      j.nodes.push({ name: "joint" });
      j.scenes[0].nodes.push(1);
      j.skins = [{ joints: [1] }];
      j.nodes[0].skin = 0;
      const count = j.accessors[0].count, data = new Uint8Array(count * 4);
      const a = { type: "VEC4", componentType: 5121, count };
      p.attributes.JOINTS_0 = j.accessors.push({ ...a, bufferView: append(doc, data) }) - 1;
      for (let i = 0; i < count; i++) data[i * 4] = 255;
      p.attributes.WEIGHTS_0 = j.accessors.push({ ...a, normalized: true, bufferView: append(doc, data) }) - 1;
    } else if (kind === "ranges") j.nodes[0].extras = { sailRanges: [{ first: 3, nx: 2, ny: 2 }] };
    else j.meshes[0].primitives.push(structuredClone(p));
    const src = writeGLB(doc);
    assert.deepEqual((await simplifyGLB(src, 25)).bytes, src, kind);
  }
});

test("invalid targets, ranges, indices and compressed meshes are rejected", async () => {
  const doc = grid();
  await assert.rejects(simplifyGLB(writeGLB(doc), 0));
  doc.json.extensionsUsed = ["EXT_meshopt_compression"];
  await assert.rejects(simplifyGLB(writeGLB(doc), 50));
  delete doc.json.extensionsUsed;
  doc.json.bufferViews[0].byteLength -= 4;
  await assert.rejects(simplifyGLB(writeGLB(doc), 50));
  doc.json.bufferViews[0].byteLength += 4;
  const bufferView = append(doc, new Uint8Array([0, 1, 255, 255, 2, 0]));
  doc.json.meshes[0].primitives[0].indices = doc.json.accessors.push({
    bufferView, componentType: 5123, type: "SCALAR", count: 3,
  }) - 1;
  await assert.rejects(simplifyGLB(writeGLB(doc), 50));
});
