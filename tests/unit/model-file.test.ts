import { describe, expect, it } from "vitest";
import { checkModelHeader, kindFromFileName, MAX_MODEL_BYTES } from "@/features/food-3d/model-file";

function glbHeader(version: number, length: number) {
  const bytes = new Uint8Array(16);
  bytes.set([0x67, 0x6c, 0x54, 0x46]); // "glTF"
  const view = new DataView(bytes.buffer);
  view.setUint32(4, version, true);
  view.setUint32(8, length, true);
  return bytes;
}

describe("checkModelHeader", () => {
  it("accepts a glTF 2.0 binary whose length matches the file", () => {
    expect(checkModelHeader("glb", glbHeader(2, 4096), 4096)).toEqual({ ok: true });
  });

  it("rejects wrong magic, version 1, truncated files and oversize files", () => {
    expect(checkModelHeader("glb", new Uint8Array(16), 4096).ok).toBe(false);
    expect(checkModelHeader("glb", glbHeader(1, 4096), 4096).ok).toBe(false);
    expect(checkModelHeader("glb", glbHeader(2, 8192), 4096)).toMatchObject({ error: expect.stringMatching(/incomplete/) });
    expect(checkModelHeader("glb", glbHeader(2, MAX_MODEL_BYTES + 1), MAX_MODEL_BYTES + 1).ok).toBe(false);
    expect(checkModelHeader("glb", new Uint8Array(4), 4).ok).toBe(false);
  });

  it("accepts a ZIP-based USDZ and rejects other files", () => {
    const zip = new Uint8Array(16);
    zip.set([0x50, 0x4b, 0x03, 0x04]);
    expect(checkModelHeader("usdz", zip, 2048)).toEqual({ ok: true });
    expect(checkModelHeader("usdz", glbHeader(2, 2048), 2048).ok).toBe(false);
  });
});

describe("kindFromFileName", () => {
  it("maps extensions case-insensitively", () => {
    expect(kindFromFileName("Biryani.GLB")).toBe("glb");
    expect(kindFromFileName("dish.usdz")).toBe("usdz");
    expect(kindFromFileName("dish.gltf")).toBeNull();
  });
});
