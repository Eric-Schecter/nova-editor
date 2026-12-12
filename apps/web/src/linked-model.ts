const maxBytes = 128 * 1024 * 1024;

export async function fetchLinkedGLB(value: string, base: string, progress?: (percent: number) => void): Promise<File> {
  const url = new URL(value, base);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && url.origin === new URL(base).origin))
    throw Error("Use an HTTPS URL or a same-origin GLB path.");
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
