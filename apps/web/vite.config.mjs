import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const resource = path => fileURLToPath(new URL("./public/" + path, import.meta.url));

export default defineConfig(({ command }) => {
  return {
    plugins: [{
      name: "nova-startup",
      resolveId(id) {
        if (id === "nova-web-sdk") return resource("sdk/src/Nova.js");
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
            tag: "link", injectTo: "head", attrs: { rel: "preload", as: "fetch", fetchpriority: "low", crossorigin: "", href: "./" + href },
          }));
        },
      },
    }],
  };
});
