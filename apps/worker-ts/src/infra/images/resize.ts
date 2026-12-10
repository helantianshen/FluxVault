import { PhotonImage, resize, SamplingFilter } from "@cf-wasm/photon/workerd";
import { imageSize } from "image-size";
import { Fault } from "../../fault";

const maxPixels = 12 * 1024 * 1024;

function hasAlphaTransparency(image: PhotonImage): boolean {
  const pixels = image.get_raw_pixels();
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i]! < 255) return true;
  }
  return false;
}

/** 读取尺寸后才允许 WASM 解码，处理完成立即释放 WASM 中的像素。 */
export function resizePreview(bytes: Uint8Array, type: string, edge: number) {
  let source: PhotonImage | undefined;
  let scaled: PhotonImage | undefined;
  try {
    if (type === "image/avif") throw new Error("unsupported format");
    const { width, height } = imageSize(bytes);
    if (
      !width ||
      !height ||
      width > 8192 ||
      height > 8192 ||
      width * height > maxPixels
    )
      throw new Fault(
        "preview_unavailable",
        "图片像素超出缩略预览上限，请下载原图查看",
      );
    source = PhotonImage.new_from_byteslice(bytes);
    if (source.get_width() !== width || source.get_height() !== height)
      throw new Error("invalid image dimensions");
    const longest = Math.max(width, height);
    if (longest > edge)
      scaled = resize(
        source,
        Math.max(1, Math.floor((width * edge) / longest)),
        Math.max(1, Math.floor((height * edge) / longest)),
        SamplingFilter.Triangle,
      );
    const image = scaled ?? source;
    const quality = edge <= 200 ? 75 : 80;
    return type === "image/jpeg" || !hasAlphaTransparency(image)
      ? { bytes: image.get_bytes_jpeg(quality), type: "image/jpeg" }
      : { bytes: image.get_bytes(), type: "image/png" };
  } catch (error) {
    if (error instanceof Fault) throw error;
    throw new Fault("preview_unavailable", "无法生成缩略预览，请下载原图查看");
  } finally {
    scaled?.free();
    source?.free();
  }
}
