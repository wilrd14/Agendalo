const signatures = {
  "image/png": (b: Uint8Array) =>
    startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  "image/jpeg": (b: Uint8Array) => startsWith(b, [0xff, 0xd8, 0xff]),
  "image/webp": (b: Uint8Array) =>
    startsWith(b, [82, 73, 70, 70]) && startsWith(b.subarray(8), [87, 69, 66, 80]),
  "image/gif": (b: Uint8Array) =>
    startsWith(b, [71, 73, 70, 56, 55, 97]) || startsWith(b, [71, 73, 70, 56, 57, 97]),
};

function startsWith(bytes: Uint8Array, marker: number[]) {
  return bytes.length >= marker.length && marker.every((part, index) => bytes[index] === part);
}

export const imageExtensions: Readonly<Record<string, string>> = Object.freeze({
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif",
});

export function matchesImageType(mime: string, bytes: Uint8Array) {
  if (!Object.hasOwn(signatures, mime)) return false;
  return signatures[mime as keyof typeof signatures](bytes);
}

export class UploadLimitError extends Error {}

export async function readBoundedMultipart(req: Request, max: number) {
  const type = req.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data\s*;/i.test(type) || !req.body) {
    throw new TypeError("Invalid multipart request");
  }
  const length = req.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > max)) {
    throw new UploadLimitError("Upload exceeds the request limit");
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      total += chunk.value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => undefined);
        throw new UploadLimitError("Upload exceeds the request limit");
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let position = 0;
  for (const chunk of chunks) {
    body.set(chunk, position);
    position += chunk.byteLength;
  }
  return new Response(body, { headers: { "Content-Type": type } }).formData();
}
