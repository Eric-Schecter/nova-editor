const maxBytes = 128 * 1024 * 1024;

export async function fetchLinkedGLB(value: string, base: string, progress?: (percent: number) => void): Promise<File> {
  const url = new URL(value, base);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && url.origin === new URL(base).origin))
    throw Error("Use an HTTPS URL or a same-origin GLB path.");
  // Only the exact bundled example has immutable parts. Signed URLs and
  // arbitrary user links must always fetch the URL as supplied.
  if (typeof __HELMET_PARTS__ !== "undefined" && __HELMET_PARTS__.length &&
      url.href === new URL("examples/DamagedHelmet.glb", base).href) {
    const controller = new AbortController();
    let finished = 0;
    try {
      const parts = await Promise.all(__HELMET_PARTS__.map(async path => {
        const response = await fetch(new URL(path, base), {
          credentials: "omit", signal: controller.signal,
        });
        if (!response.ok) throw Error("Missing sample part");
        const bytes = await response.arrayBuffer();
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        const hash = Array.from(new Uint8Array(digest, 0, 8),
          b => b.toString(16).padStart(2, "0")).join("");
        if (!path.endsWith(hash + ".bin")) throw Error("Invalid sample part");
        progress?.(Math.floor(++finished * 100 / __HELMET_PARTS__.length));
        return bytes;
      }));
      return new File(parts, "DamagedHelmet.glb", { type: "model/gltf-binary" });
    } catch {
      // A stale page may outlive its hashed assets during a deployment.
      controller.abort();
      progress?.(0);
    }
  }
  const response = await fetch(url, { credentials: "omit" });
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
