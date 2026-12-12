import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createRasterMotion } from "../apps/web/src/raster-motion";

function setup(t: TestContext, mode = "raster") {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const scales: number[] = [];
  const shadows = { enabled: false, softness: 1.8, samples: 2, halfResolution: true };
  const renderer = {
    getRenderMode: () => mode,
    getRenderScale: () => scales.at(-1) ?? 0.75,
    setRenderScale: (value: number) => scales.push(value),
    getShadows: () => ({ ...shadows }),
    setShadows: (value: Partial<typeof shadows>) => Object.assign(shadows, value),
  };
  let redraws = 0;
  const motion = createRasterMotion(() => redraws++);
  return { renderer, scales, shadows, motion, redraws: () => redraws };
}

test("editing reduces resolution only during sustained slow frames and restores the mobile scale on idle", t => {
  const { renderer, scales, shadows, motion, redraws } = setup(t);
  const original = { ...shadows };
  motion.move(renderer, "editing");
  assert.deepEqual(shadows, { ...original, samples: 1, halfResolution: false });
  [60, 12, 23, 22, 9, 25, 30].forEach(motion.recordFrame);
  assert.deepEqual(scales, []);
  assert.equal(motion.overlap, false);
  motion.recordFrame(28);
  assert.equal(motion.overlap, true);
  assert.equal(scales.length, 1);
  assert.ok(scales[0] < 0.75 && scales[0] >= 0.375);
  t.mock.timers.tick(200);
  motion.move(renderer, "editing");
  [85, 90, 110].forEach(motion.recordFrame);
  t.mock.timers.tick(219);
  assert.equal(scales.length, 1);
  assert.equal(redraws(), 0);
  t.mock.timers.tick(1);
  assert.equal(motion.overlap, false);
  assert.deepEqual(shadows, original);
  assert.equal(scales[1], 0.75);
  t.mock.timers.tick(1000);
  assert.equal(redraws(), 1);
});

test("ending a gesture cancels restoration and presentation keeps the original resolution", t => {
  const { renderer, scales, motion, redraws } = setup(t);
  motion.move(renderer, "editing");
  [80, 80, 90].forEach(motion.recordFrame);
  motion.finish();
  assert.deepEqual(scales, [0.375, 0.75]);
  motion.move(renderer, "presentation");
  [80, 90, 100, 110].forEach(motion.recordFrame);
  assert.equal(motion.overlap, false);
  motion.finish();
  t.mock.timers.tick(500);
  assert.deepEqual(scales, [0.375, 0.75]);
  assert.equal(redraws(), 2);
});

test("hybrid and ray tracing never enter raster interaction mode", t => {
  for (const mode of ["hybrid", "ray-tracing"]) {
    const { renderer, scales, shadows, motion, redraws } = setup(t, mode);
    motion.move(renderer, "editing");
    [90, 90, 90].forEach(motion.recordFrame);
    assert.equal(shadows.samples, 2);
    motion.finish();
    assert.deepEqual(scales, []);
    assert.equal(redraws(), 0);
    t.mock.timers.reset();
  }
});
