import { simplifyGLB } from "../../../packages/asset-system/simplify-glb";

self.onmessage = async ({ data }: MessageEvent<{ bytes: Uint8Array; percent: number }>) => {
  try {
    const result = await simplifyGLB(data.bytes, data.percent);
    self.postMessage(result, { transfer: [result.bytes.buffer] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
