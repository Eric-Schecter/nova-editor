import { MeshoptSimplifier } from "meshoptimizer/simplifier";
import { compactBufferViews } from "./convert-gltf";
import { readGLB, writeGLB, type GLB } from "./index";

export type OptimizedGLB = {
  bytes: Uint8Array;
  beforeTriangles: number;
  afterTriangles: number;
};

const limit = 128 * 1024 * 1024;
const aligned = (size: number) => Math.ceil(size / 4) * 4;

function checked(value: number, min = 0) {
  if (!Number.isSafeInteger(value) || value < min) throw Error("Invalid GLB layout");
  return value;
}

// Keep the original accessor numbers. Nodes, clips, materials, images
// and application-specific metadata can all refer to the existing arrays.
function stream(doc: GLB, id: number, index = false) {
  const a = doc.json.accessors[checked(id)];
  const v = doc.json.bufferViews[checked(a.bufferView)];
  const components = ["", "SCALAR", "VEC2", "VEC3", "VEC4"].indexOf(a.type);
  const ct = a.componentType;
  const size = [1, 1, 2, 2, 0, 4, 4][ct - 5120];
  if (components < 1 || !size || a.sparse ||
      (index && (components !== 1 || ![5121, 5123, 5125].includes(ct) || a.normalized || v.byteStride)))
    throw Error("Invalid mesh accessor");
  const width = size * components;
  const stride = checked(v.byteStride ?? width, width);
  const start = checked(a.byteOffset ?? 0);
  const count = checked(a.count, 1);
  if (stride > 252 || stride % size || ((v.byteOffset ?? 0) + start) % size ||
      start + (count - 1) * stride + width > v.byteLength)
    throw Error("Mesh accessor out of bounds");
  const bytes = doc.bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  function read(i: number, c = 0) {
    const off = start + i * stride + c * size;
    switch (ct) {
      case 5120: return view.getInt8(off);
      case 5121: return view.getUint8(off);
      case 5122: return view.getInt16(off, true);
      case 5123: return view.getUint16(off, true);
      case 5125: return view.getUint32(off, true);
      case 5126: return view.getFloat32(off, true);
      default: throw Error("Invalid component type");
    }
  }
  function metric(i: number, c: number) {
    const value = read(i, c);
    if (!a.normalized) return value;
    const divisor = [127, 255, 32767, 65535][ct - 5120];
    if (!divisor) throw Error("Invalid normalized attribute");
    return Math.max(-1, value / divisor);
  }
  return { a, bytes, read, metric, stride, width, count, start, components };
}

type Stream = ReturnType<typeof stream>;

// Index by the complete vertex, including UV seams, hard normals and colors.
// Always compare bytes on hash collisions. Representatives index the input.
function weld(attributes: Stream[], index?: Stream) {
  const n = attributes[0].count;
  const slots = new Uint32Array(2 ** Math.ceil(Math.log2(n * 2)));
  const remap = new Uint32Array(n);
  const representatives = new Uint32Array(n);
  const indices = new Uint32Array(index?.count ?? n);
  let count = 0;
  function equal(i: number, j: number) {
    for (const a of attributes) {
      const left = a.start + i * a.stride, right = a.start + j * a.stride;
      for (let k = 0; k < a.width; ++k)
        if (a.bytes[left + k] !== a.bytes[right + k]) return false;
    }
    return true;
  }
  for (let k = 0; k < indices.length; ++k) {
    const i = index ? index.read(k) : k;
    if (i >= n) throw Error("Mesh index out of bounds");
    if (!remap[i]) {
      let hash = 2166136261;
      for (const a of attributes) {
        const start = a.start + i * a.stride;
        for (let b = 0; b < a.width; ++b) hash = Math.imul(hash ^ a.bytes[start + b], 16777619);
      }
      let slot = (hash ^ (hash >>> 16)) & (slots.length - 1);
      while (slots[slot] && !equal(i, representatives[slots[slot] - 1]))
        slot = (slot + 1) & (slots.length - 1);
      if (!slots[slot]) {
        representatives[count] = i;
        slots[slot] = ++count;
      }
      remap[i] = slots[slot];
    }
    indices[k] = remap[i] - 1;
  }
  return { indices, vertices: representatives.subarray(0, count) };
}

function reduce(indices: Uint32Array, vertices: Uint32Array, attrs: Map<string, Stream>, percent: number) {
  const target = 3 * Math.max(1, Math.floor(indices.length / 3 * percent / 100));
  if (target >= indices.length) return indices;
  const pos = attrs.get("POSITION")!;
  const fields: Stream[] = [], weights: number[] = [];
  for (const [name, size, weight] of [["NORMAL", 3, 0.5], ["TEXCOORD_0", 2, 0.25]] as const) {
    const a = attrs.get(name);
    if (a) {
      if (a.components !== size) throw Error("Invalid normal or UV");
      fields.push(a);
      for (let i = 0; i < size; ++i) weights.push(weight);
    }
  }
  const positions = new Float32Array(vertices.length * 3);
  const values = new Float32Array(vertices.length * weights.length);
  let p = 0, v = 0;
  for (const i of vertices) {
    for (let c = 0; c < 3; ++c) positions[p++] = pos.read(i, c);
    for (const a of fields)
      for (let c = 0; c < a.components; ++c) values[v++] = a.metric(i, c);
  }
  if (!positions.every(Number.isFinite) || !values.every(Number.isFinite))
    throw Error("Invalid vertex value");
  // Stop at the error limit even if intricate rigging cannot reach the target.
  const [result] = weights.length
    ? MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, values, weights.length, weights, null, target, 0.01)
    : MeshoptSimplifier.simplify(indices, positions, 3, target, 0.01);
  return result.length ? result : indices;
}

function rewriteAttribute(a: Stream, vertices: Uint32Array) {
  const stride = aligned(a.width);
  const bytes = new Uint8Array(vertices.length * stride);
  const min = Array(a.components).fill(Infinity), max = Array(a.components).fill(-Infinity);
  for (let k = 0; k < vertices.length; ++k) {
    const i = vertices[k], start = a.start + i * a.stride;
    bytes.set(a.bytes.subarray(start, start + a.width), k * stride);
    if (a.a.min || a.a.max) {
      for (let c = 0; c < a.components; ++c) {
        const x = a.read(i, c);
        min[c] = Math.min(min[c], x);
        max[c] = Math.max(max[c], x);
      }
    }
  }
  if (a.a.min) a.a.min = min;
  if (a.a.max) a.a.max = max;
  a.a.count = vertices.length;
  delete a.a.byteOffset;
  return bytes;
}

// Shared geometry and animation data must not be modified by an unrelated primitive.
function references(json: any) {
  const accessors = new Map<number, number>();
  const add = (id: number) => {
    if (id !== undefined) accessors.set(id, (accessors.get(id) ?? 0) + 1);
  };
  for (const m of json.meshes) for (const p of m.primitives) {
    add(p.indices);
    for (const attrs of [p.attributes, ...(p.targets ?? [])])
      for (const id of Object.values<number>(attrs)) add(id);
  }
  for (const skin of json.skins ?? []) add(skin.inverseBindMatrices);
  for (const animation of json.animations ?? [])
    for (const sampler of animation.samplers) { add(sampler.input); add(sampler.output); }
  for (const n of json.nodes ?? [])
    for (const id of Object.values<number>(n.extensions?.EXT_mesh_gpu_instancing?.attributes ?? {})) add(id);
  return accessors;
}

export async function simplifyGLB(source: Uint8Array, percent: number): Promise<OptimizedGLB> {
  if (![25, 50, 75, 100].includes(percent)) throw Error("Invalid triangle target");
  const doc = readGLB(source), j = doc.json;
  if (doc.extra.length || !j.meshes?.length || !j.accessors?.length || !j.bufferViews?.length ||
      j.images?.some((image: any) => image.uri && !image.uri.startsWith("data:")) ||
      j.extensionsUsed?.some((ext: string) => /meshopt_compression|draco_mesh_compression|structural_metadata/.test(ext)))
    throw Error("Choose a self-contained GLB with uncompressed meshes");
  const oldViews = new Set<number>();
  const length = checked(j.buffers?.[0]?.byteLength, 1);
  for (const [id, v] of j.bufferViews.entries()) {
    const start = checked(v.byteOffset ?? 0), end = start + checked(v.byteLength, 1);
    if (v.buffer !== 0 || v.extensions || end > doc.bin.length || end > length)
      throw Error("Invalid or compressed GLB buffer view");
    oldViews.add(id);
  }

  // Append new streams independently, then remove only unreferenced views.
  // Interleaved attributes can share a view with each other or unchanged data.
  const parts: Uint8Array[] = [];
  let size = doc.bin.length;
  function append(a: any, bytes: Uint8Array, target: number, byteStride?: number) {
    a.bufferView = j.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: bytes.length, target, byteStride }) - 1;
    size += aligned(bytes.length);
    if (size - doc.bin.length > limit) throw Error("Optimized geometry exceeds 128 MiB");
    parts.push(bytes);
  }
  const refs = references(j);
  const protectedMeshes = new Set<number>();
  for (const n of j.nodes ?? [])
    if (n.extras?.sailRanges !== undefined || n.skin !== undefined) protectedMeshes.add(n.mesh);
  let beforeTriangles = 0, afterTriangles = 0;
  await MeshoptSimplifier.ready;
  for (const [meshId, mesh] of j.meshes.entries()) for (const p of mesh.primitives) {
    if ((p.mode ?? 4) !== 4) continue;
    const count = checked(j.accessors[p.indices ?? p.attributes.POSITION].count, 1);
    if (count % 3) throw Error("Invalid triangle count");
    beforeTriangles += count / 3;
    afterTriangles += count / 3;
    if (p.extensions?.KHR_draco_mesh_compression) throw Error("Draco GLB geometry is not supported");
    if (protectedMeshes.has(meshId) || p.targets?.length || Object.keys(p.attributes).length > 16 ||
        Object.keys(p.attributes).some(k => /^(JOINTS|WEIGHTS)_/.test(k))) continue;
    const ids = Object.values<number>(p.attributes);
    if (p.indices !== undefined) ids.push(p.indices);
    if (ids.some(id => refs.get(id) !== 1 || j.accessors[id].sparse || j.accessors[id].bufferView === undefined)) continue;
    const attrs = new Map(Object.entries<number>(p.attributes).map(([name, id]) => [name, stream(doc, id)]));
    const pos = attrs.get("POSITION");
    if (!pos || pos.a.componentType !== 5126 || pos.components !== 3) continue;
    const index = p.indices === undefined ? undefined : stream(doc, p.indices, true);
    const streams = [...attrs.values()];
    if (streams.some(a => a.count !== pos.count)) throw Error("Inconsistent vertex counts");
    if (pos.count > 2000000 || count > 12000000) continue;
    const { indices, vertices } = weld(streams, index);
    const simplified = reduce(indices, vertices, attrs, percent);
    const [remap, vertexCount] = MeshoptSimplifier.compactMesh(simplified);
    const retained = new Uint32Array(vertexCount);
    for (let i = 0; i < remap.length; i++)
      if (remap[i] < vertexCount) retained[remap[i]] = vertices[i];
    if (vertexCount === pos.count && simplified.length === count &&
        (index?.a.componentType !== 5125 || vertexCount > 65535)) continue;
    const packed = vertexCount <= 65535 ? new Uint16Array(simplified) : simplified;
    for (const a of streams)
      append(a.a, rewriteAttribute(a, retained), 34962, a.width % 4 ? aligned(a.width) : undefined);
    if (!index) p.indices = j.accessors.push({ type: "SCALAR" }) - 1;
    const accessor = j.accessors[p.indices];
    delete accessor.byteOffset;
    if (accessor.min) accessor.min = [0];
    if (accessor.max) accessor.max = [vertexCount - 1];
    accessor.count = simplified.length;
    accessor.componentType = packed.BYTES_PER_ELEMENT === 2 ? 5123 : 5125;
    append(accessor, new Uint8Array(packed.buffer, packed.byteOffset, packed.byteLength), 34963);
    afterTriangles -= (count - simplified.length) / 3;
  }
  if (!beforeTriangles) throw Error("No triangle meshes in this GLB");
  const original = { bytes: source, beforeTriangles, afterTriangles: beforeTriangles };
  if (!parts.length) return original;
  const combined = new Uint8Array(size);
  combined.set(doc.bin);
  let offset = doc.bin.length;
  for (const part of parts) {
    combined.set(part, offset);
    offset += aligned(part.length);
  }
  const bin = compactBufferViews(j, combined, oldViews);
  if (bin.length >= source.length) return original;
  j.buffers[0].byteLength = bin.length;
  const bytes = writeGLB({ ...doc, bin });
  return bytes.length < source.length ? { bytes, beforeTriangles, afterTriangles } : original;
}
