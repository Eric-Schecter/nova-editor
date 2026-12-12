export type RasterQuality = "editing" | "presentation";

type MotionRenderer = {
  getRenderMode(): string;
  getRenderScale(): number;
  setRenderScale(scale: number): void;
  getShadows(): { samples: number; halfResolution: boolean };
  setShadows(settings: { samples: number; halfResolution: boolean }): void;
};

// The SDK resizes its render targets when the scale changes. Allow one
// downshift per gesture, then restore the original (possibly mobile) scale.
export function createRasterMotion(invalidate: () => void) {
  let active: {
    renderer: MotionRenderer;
    scale: number;
    samples: number;
    halfResolution: boolean;
    adaptive: boolean;
    reduced: boolean;
    slowFrames: number;
    fastest: number;
  } | undefined;
  let timer: ReturnType<typeof setTimeout>;

  function finish() {
    if (!active) return;
    clearTimeout(timer);
    const { renderer, scale, reduced, samples, halfResolution } = active;
    active = undefined;
    if (reduced) renderer.setRenderScale(scale);
    renderer.setShadows({ samples, halfResolution });
    invalidate();
  }

  return {
    finish,
    get overlap() {
      return active?.reduced ?? false;
    },
    move(renderer: MotionRenderer, quality: RasterQuality) {
      if (renderer.getRenderMode() !== "raster") return;
      if (!active) {
        const { samples, halfResolution } = renderer.getShadows();
        active = {
          renderer, samples, halfResolution, scale: renderer.getRenderScale(),
          adaptive: quality === "editing", reduced: false, slowFrames: 0, fastest: Infinity,
        };
        renderer.setShadows({ samples: 1, halfResolution: false });
      }
      clearTimeout(timer);
      timer = setTimeout(finish, 220);
    },
    recordFrame(ms: number) {
      if (!active?.adaptive || active.reduced) return;
      // Ignore isolated stalls (shader compilation, scene sync). Base the
      // pixel budget on the fastest of three consecutive over-budget frames.
      if (ms <= 1000 / 60) {
        active.slowFrames = 0;
        active.fastest = Infinity;
        return;
      }
      active.fastest = Math.min(active.fastest, ms);
      if (++active.slowFrames < 3) return;
      const factor = Math.max(0.5, Math.sqrt(10 / active.fastest));
      active.renderer.setRenderScale(active.scale * factor);
      active.reduced = true;
    },
  };
}
