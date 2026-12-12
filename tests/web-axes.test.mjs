import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadGLB } from "../deps/nova/web/src/ModelData.js";
import { modelVertexFloats } from "../deps/nova/web/src/ModelVertex.js";
import { packMaterials } from "../deps/nova/web/src/MaterialData.js";

const dir = "apps/web/public/viewport/";
const manifest = name => JSON.parse(readFileSync(dir + name, "utf8"));
const mesh = name => loadGLB("data:model/gltf-binary;base64," +
  readFileSync(dir + name + ".glb").toString("base64"), { pack: false });

test("web axes preserve every original face, its world position and opaque material color", async () => {
  const web = manifest("manifest-web.json"), original = manifest("manifest.json");
  assert.deepEqual(web.map(h => h.name), ["ground", "grid", "axes"]);
  assert.deepEqual(web.slice(0, 2), original.slice(0, 2));
  const { vertices, materials } = await mesh("axes");
  const { world } = web[2];
  assert.equal(materials.length, 1);
  assert.equal(materials[0].alphaMode, "OPAQUE");
  assert.ok(materials[0].doubleSided);
  assert.equal(materials[0].metallic, 0);
  assert.equal(materials[0].roughness, 1);
  let at = 0;
  for (const axis of original.slice(2)) {
    const prev = await mesh(axis.name);
    for (let i = 0; i < prev.vertices.length; i += modelVertexFloats, at += modelVertexFloats) {
      for (let k = 0; k < 3; k++) {
        const actual = vertices[at + k] * world[k * 5] + world[12 + k];
        const expected = prev.vertices[i + k] * axis.world[k * 5] + axis.world[12 + k];
        assert.ok(Math.abs(actual - expected) < 1e-6);
        assert.equal(vertices[at + 4 + k], prev.vertices[i + 4 + k]);
        const color = vertices[at + 16 + k] * materials[0].baseColor[k];
        assert.ok(Math.abs(color - prev.materials[0].baseColor[k]) < 1e-6);
      }
    }
  }
  assert.equal(at, vertices.length);
});

test("packed emissive swatches keep distinct colors even in an empty viewport", async () => {
  const axes = await mesh("axes"), ground = await mesh("ground");
  assert.equal(ground.materials[0].alphaMode, "BLEND");
  const atlas = packMaterials({ materials: [...axes.materials, ...ground.materials] });
  const { width, height, pixels } = atlas.images[4];
  const [sx, sy, tx, ty] = atlas.materialRecords.slice(44, 48);
  for (let axis = 0; axis < 3; axis++) {
    const expected = (await mesh("axis-" + axis)).materials[0].emissive;
    for (let i = 36 * axis; i < 36 * (axis + 1); i++) {
      const x = (axes.vertices[i * modelVertexFloats + 8] * sx + tx) * width - 0.5;
      const y = (axes.vertices[i * modelVertexFloats + 9] * sy + ty) * height - 0.5;
      // Every texel contributing to bilinear filtering must be the intended hue.
      for (const u of [Math.floor(x), Math.ceil(x)])
        for (const v of [Math.floor(y), Math.ceil(y)])
          for (let c = 0; c < 3; c++) {
            const srgb = pixels[(u + v * width) * 4 + c] / 255;
            const linear = ((srgb + 0.055) / 1.055) ** 2.4;
            assert.ok(Math.abs(linear * axes.materials[0].emissive[c] - expected[c]) < 0.001);
          }
    }
  }
});
