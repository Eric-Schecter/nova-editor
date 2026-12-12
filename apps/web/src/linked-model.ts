const maxBytes = 128 * 1024 * 1024;

export async function fetchLinkedGLB(value: string, base: string, progress?: (percent: number) => void): Promise<File> {
  const url = new URL(value, base);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && url.origin === new URL(base).origin))
    throw Error("Use an HTTPS URL or a same-origin GLB path.");
  // Mirror only our public demo, never user URLs, signed queries or other deployments.
  if (url.href === "https://eric-schecter.github.io/nova-editor/examples/DamagedHelmet.glb" &&
      url.origin === new URL(base).origin) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const mirror = await fetch(
        "https://raw.githubusercontent.com/Eric-Schecter/nova-editor/eaaf7a508134ef80eaea69bbc134b773b9e14fee/examples/DamagedHelmet.glb",
        { credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal },
      );
      if (mirror.ok) {
        const file = await readModel(mirror, url, progress);
        const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
        const hash = Array.from(new Uint8Array(digest),
          b => b.toString(16).padStart(2, "0")).join("");
        if (hash === "a1e3b04de97b11de564ce6e53b95f02954a297f0008183ac63a4f5974f6b32d8")
          return file;
      }
    } catch {
      // Raw may be blocked or slow. The original Pages URL remains usable.
    } finally {
      clearTimeout(timer);
    }
    progress?.(0);
  }
  const response = await fetch(url, { credentials: "omit" });
  return readModel(response, url, progress);
}

async function readModel(response: Response, url: URL, progress?: (percent: number) => void) {
  if (!response.ok || !response.body) throw Error(`Download failed (HTTP ${response.status}).`);
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body.cancel();
    throw Error("The GLB exceeds 128 MiB.");
  }
  const length = Number(response.headers.get("content-length"));
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw Error("The GLB exceeds 128 MiB.");
      }
      if (length > 0) progress?.(Math.min(99, Math.floor(size * 100 / length)));
      chunks.push(new Uint8Array(value));
    }
  } finally {
    reader.releaseLock();
  }
  progress?.(100);
  const name = url.pathname.split("/").at(-1) || "Model";
  let decoded = name;
  try { decoded = decodeURIComponent(name); } catch { /* Keep the URL filename. */ }
  return new File(chunks, /\.glb$/i.test(decoded) ? decoded : decoded + ".glb", {
    type: "model/gltf-binary",
  });
}
