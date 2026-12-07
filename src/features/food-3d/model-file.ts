/** File rules for 3D models. Shared by the browser (before upload) and the server (after upload). */

export type ModelKind = "glb" | "usdz";

/** Storage bucket limit is 50 MB; phones struggle well before that. */
export const MAX_MODEL_BYTES = 50 * 1024 * 1024;
export const RECOMMENDED_MODEL_BYTES = 10 * 1024 * 1024;

export const MODEL_ACCEPT: Record<ModelKind, string> = {
  glb: ".glb,model/gltf-binary",
  usdz: ".usdz,model/vnd.usdz+zip",
};
export const MODEL_CONTENT_TYPE: Record<ModelKind, string> = {
  glb: "model/gltf-binary",
  usdz: "model/vnd.usdz+zip",
};

export function kindFromFileName(name: string): ModelKind | null {
  const ext = name.toLowerCase().split(".").pop();
  return ext === "glb" || ext === "usdz" ? ext : null;
}

/**
 * Checks the first bytes of a model file.
 * GLB: "glTF" magic, container version 2, and the length field must equal the file size.
 * USDZ: an uncompressed ZIP archive ("PK\x03\x04").
 */
export function checkModelHeader(
  kind: ModelKind,
  header: Uint8Array,
  totalBytes: number,
): { ok: true } | { ok: false; error: string } {
  if (!totalBytes || totalBytes > MAX_MODEL_BYTES)
    return { ok: false, error: "Models must be smaller than 50 MB." };
  if (header.length < 12)
    return { ok: false, error: "This file is too small to be a 3D model." };
  if (kind === "glb") {
    const magic = String.fromCharCode(
      header[0],
      header[1],
      header[2],
      header[3],
    );
    const view = new DataView(
      header.buffer,
      header.byteOffset,
      header.byteLength,
    );
    if (magic !== "glTF")
      return {
        ok: false,
        error:
          "This is not a GLB file. Export the model as binary glTF (.glb).",
      };
    if (view.getUint32(4, true) !== 2)
      return { ok: false, error: "Only glTF 2.0 models are supported." };
    if (view.getUint32(8, true) !== totalBytes)
      return { ok: false, error: "The GLB file is incomplete or damaged." };
    return { ok: true };
  }
  if (
    header[0] !== 0x50 ||
    header[1] !== 0x4b ||
    header[2] !== 0x03 ||
    header[3] !== 0x04
  ) {
    return { ok: false, error: "This is not a USDZ file." };
  }
  return { ok: true };
}
