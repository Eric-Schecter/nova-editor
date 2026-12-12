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
        handler(_, { bundle }) {
          if (command !== "build") return [];
          const sdk = Object.values(bundle).find(chunk =>
            chunk.type === "chunk" && chunk.facadeModuleId === resource("sdk/src/Nova.js"));
          const assets = [
            "viewport/manifest-web.json", "viewport/ground.glb", "viewport/axes.glb",
            ...["model-aa-no-sheen.json", "model-deferred-raster-no-sheen.json",
              "model-gbuffer.json", "model-oit-no-sheen.json", "smaa-area.bin",
              "smaa-search.bin", ...[1, 3, 4, 5, 6, 8, 29].map(id => 'aa-' + id + '.json')].map(file => "sdk/generated/" + file),
          ].map(href => ({
            tag: "link", injectTo: "head", attrs: { rel: "preload", as: "fetch", fetchpriority: "low", crossorigin: "", href: "./" + href },
          }));
          if (sdk) assets.unshift({
            tag: "link", injectTo: "head",
            attrs: { rel: "modulepreload", crossorigin: "", href: "./" + sdk.fileName },
          });
          return assets;
        },
      },
    }],
  };
});
