// @vitest-environment node
import { describe, expect, it } from "vitest";
import { matchesImageType, readBoundedMultipart, UploadLimitError } from "./image-upload";

describe("image uploads", () => {
  it("identifies normal supported image signatures", () => {
    expect(matchesImageType("image/png", Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10))).toBe(true);
    expect(matchesImageType("image/jpeg", Uint8Array.of(255, 216, 255))).toBe(true);
    expect(matchesImageType("image/webp", new TextEncoder().encode("RIFF0000WEBP"))).toBe(true);
    expect(matchesImageType("image/gif", new TextEncoder().encode("GIF89a"))).toBe(true);
  });

  it("parses a normal form within budget", async () => {
    const input = new FormData();
    input.set("businessId", "business-example");
    const request = new Request("http://localhost/upload", { method: "POST", body: input });
    expect((await readBoundedMultipart(request, 1024)).get("businessId")).toBe("business-example");
  });

  it("enforces the configured request size", async () => {
    const input = new FormData();
    input.set("businessId", "business-example");
    const request = new Request("http://localhost/upload", { method: "POST", body: input });
    await expect(readBoundedMultipart(request, 4)).rejects.toBeInstanceOf(UploadLimitError);
  });
});
