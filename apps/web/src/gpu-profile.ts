import type { Camera } from "../../../packages/editor-core/src/viewport";

export type PassTiming = {
  frameId: number;
  shadowReplayMs?: number;
  shadowGuides?: { pixels: number; misses: number };
  gpuSpanMs: number;
  stages: { name: string; completionDeltaMs: number }[];
};
type ProfileRenderer = {
  drawFrame(): Promise<unknown>;
  setCamera(camera: Camera): void;
  setShadows(settings: { samples?: number; halfResolution?: boolean }): void;
  getShadows(): { samples: number; halfResolution: boolean };
  getRasterPassTiming(): PassTiming | null;
};

export async function profileRaster(
  renderer: ProfileRenderer,
  camera: Camera,
  report: (line: string) => void,
) {
  const original = renderer.getShadows();
  const nextFrame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
  try {
    for (const orbit of [false, true]) {
      for (const halfResolution of [false, true]) {
        for (const samples of [2, 1]) {
          renderer.setShadows({ samples, halfResolution });
          renderer.setCamera(camera);
          for (let frame = 0; frame < 4; frame++) {
            await nextFrame();
            await renderer.drawFrame();
          }
          const duration = orbit ? 6000 : 3500;
          const started = await nextFrame();
          let frames = 0, timed = 0, gpu = 0, now = started;
          let replay = 0, replayCount = 0, pixels = 0, misses = 0, lastFrame = -1;
          const stages = new Map<string, number>();
          while (now - started < duration) {
            if (document.hidden) throw Error("Keep the viewport tab visible during profiling.");
            if (orbit) renderer.setCamera({ ...camera, yaw: camera.yaw + 360 * (now - started) / duration });
            if (await renderer.drawFrame() === "rendered") {
              frames++;
              const timing = renderer.getRasterPassTiming();
              if (timing && timing.frameId > lastFrame) {
                lastFrame = timing.frameId;
                if (timing.shadowReplayMs !== undefined) {
                  replay += timing.shadowReplayMs;
                  replayCount++;
                }
                if (timing.shadowGuides) {
                  pixels += timing.shadowGuides.pixels;
                  misses += timing.shadowGuides.misses;
                }
                timed++;
                gpu += timing.gpuSpanMs;
                for (const stage of timing.stages)
                  stages.set(stage.name, (stages.get(stage.name) ?? 0) + stage.completionDeltaMs);
              }
            }
            now = await nextFrame();
          }
          const details = timed ? [...stages].sort((a, b) => b[1] - a[1])
            .map(([name, total]) => `${name} ${(total / timed).toFixed(2)}`).join(", ") : "";
          const extra = replayCount ? 'isolated visibility ' + (replay / replayCount).toFixed(2) + ' ms'
            : pixels ? 'guide misses ' + (100 * misses / pixels).toFixed(2) + '%'
            : (frames * 1000 / (now - started)).toFixed(1) + ' FPS';
          report(`${orbit ? "Orbit" : "Static"} / ${halfResolution ? "half" : "full"} / ${samples} spp: ${extra}; ${timed ? `GPU ${(gpu / timed).toFixed(2)} ms (completion deltas: ${details}; ${timed} frames)` : "GPU timestamps unavailable"}`);
        }
      }
    }
  } finally {
    renderer.setShadows(original);
    renderer.setCamera(camera);
  }
}
