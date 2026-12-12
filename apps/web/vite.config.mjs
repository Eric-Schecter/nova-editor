import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const resource = path => fileURLToPath(new URL("./public/" + path, import.meta.url));

export default defineConfig(({ command }) => {
  // Pages includes this optional sample. Keep the original GLB for direct downloads.
  const sample = resource("examples/DamagedHelmet.glb");
  const parts = [];
  if (command === "build" && existsSync(sample)) {
    const bytes = readFileSync(sample);
    const stride = 384 * 1024;
    for (let i = 0; i < bytes.length; i += stride) {
      const source = bytes.subarray(i, i + stride);
      const hash = createHash("sha256").update(source).digest("hex");
      parts.push({ fileName: "assets/helmet-" + hash.slice(0, 16) + ".bin", source });
    }
  }
  return {
    define: { __HELMET_PARTS__: JSON.stringify(parts.map(p => p.fileName)) },
    plugins: [{
      name: "nova-startup",
      resolveId(id) {
        if (id === "nova-web-sdk") return resource("sdk/src/Nova.js");
      },
      generateBundle() {
        for (const part of parts) this.emitFile({ type: "asset", ...part });
      },
      transformIndexHtml: {
        order: "post",
        handler() {
          if (command !== "build") return [];
          return [
            "viewport/manifest.json", "viewport/ground.glb",
            ...[0, 1, 2].map(i => "viewport/axis-" + i + ".glb"),
            ...["model-no-sheen.json", "model-deferred-no-sheen.json",
              "model-gbuffer.json", "model-oit-no-sheen.json", "smaa-area.bin",
              "smaa-search.bin"].map(file => "sdk/generated/" + file),
          ].map(href => ({
            tag: "link", attrs: { rel: "preload", as: "fetch", crossorigin: "", href: "./" + href },
          }));
        },
      },
    }],
  };
});
