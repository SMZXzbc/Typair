import { photoAccessHelper } from '@kit.MediaLibraryKit';
import { fileIo } from '@kit.CoreFileKit';
import { image } from '@kit.ImageKit';
import { camera, cameraPicker } from '@kit.CameraKit';
import { common } from '@kit.AbilityKit';
import { COVER_ASPECT, COVER_COLORS } from '../model/ProfileBackgrounds';

export class MediaDraft {
  bytes: ArrayBuffer = new ArrayBuffer(0);
  width: number = 0;
  height: number = 0;
  purpose: string = 'post';
}
// Picker grants access to only the image chosen by the user; no full-album permission is requested.
export async function pickImage(purpose: string): Promise<MediaDraft | null> {
  const picker = new photoAccessHelper.PhotoViewPicker();
  const options = new photoAccessHelper.PhotoSelectOptions();
  options.MIMEType = photoAccessHelper.PhotoViewMIMETypes.IMAGE_TYPE; options.maxSelectNumber = 1;
  const selection = await picker.select(options);
  if (!selection.photoUris.length) { return null; }
  return readPickedImage(selection.photoUris[0], purpose);
}

export async function takePhoto(context: common.UIAbilityContext): Promise<MediaDraft | null> {
  const selection = await cameraPicker.pick(context, [cameraPicker.PickerMediaType.PHOTO], { cameraPosition: camera.CameraPosition.CAMERA_POSITION_BACK });
  if (selection.resultCode !== 0 || !selection.resultUri) { return null; }
  return readPickedImage(selection.resultUri, 'chat');
}

async function readPickedImage(uri: string, purpose: string): Promise<MediaDraft> {
  const file = await fileIo.open(uri, fileIo.OpenMode.READ_ONLY);
  try {
    const stat = await fileIo.stat(file.fd);
    if (stat.size > 32 * 1024 * 1024) { throw new Error('请选取小于 32 MiB 的原始图片'); }
    const draft = new MediaDraft(); draft.bytes = new ArrayBuffer(stat.size); draft.purpose = purpose;
    let offset = 0;
    while (offset < stat.size) {
      const piece = new ArrayBuffer(stat.size - offset); const read = await fileIo.read(file.fd, piece, { offset: offset });
      if (!read) { throw new Error('无法完整读取所选图片'); }
      new Uint8Array(draft.bytes).set(new Uint8Array(piece, 0, read), offset); offset += read;
    }
    const source = image.createImageSource(draft.bytes);
    try {
      const info = await source.getImageInfo(); draft.width = info.size.width; draft.height = info.size.height;
      if (draft.width * draft.height > 16000000) { throw new Error('请选取不超过 1600 万像素的图片'); }
    } finally { source.release(); }
    return draft;
  } finally { await fileIo.close(file); }
}

export async function previewImage(draft: MediaDraft): Promise<image.PixelMap> {
  const source=image.createImageSource(draft.bytes);
  try { const scale=Math.min(1,1800/Math.max(draft.width,draft.height));return await source.createPixelMap({desiredSize:{width:Math.max(1,Math.round(draft.width*scale)),height:Math.max(1,Math.round(draft.height*scale))}}); }
  finally {source.release();}
}
export async function cropImage(draft: MediaDraft, zoom: number, x: number, y: number, square: boolean): Promise<image.PixelMap> {
  const source = image.createImageSource(draft.bytes);
  let pixel: image.PixelMap | null = null;
  try {
    const previewScale = Math.min(1, 1800 / Math.max(draft.width, draft.height));
    pixel = await source.createPixelMap({ editable: true, desiredSize: { width: Math.max(1, Math.round(draft.width * previewScale)), height: Math.max(1, Math.round(draft.height * previewScale)) } });
    const actual = await pixel.getImageInfo(); const sourceWidth = actual.size.width, sourceHeight = actual.size.height;
    const ratio = draft.purpose === 'avatar' || square ? 1 : draft.purpose === 'cover' ? COVER_ASPECT : draft.width / draft.height;
    let width = sourceWidth; let height = width / ratio;
    if (height > sourceHeight) { height = sourceHeight; width = height * ratio; }
    width = Math.max(1, Math.floor(width / zoom)); height = Math.max(1, Math.floor(height / zoom));
    await pixel.crop({ x: Math.floor((sourceWidth - width) * x), y: Math.floor((sourceHeight - height) * y), size: { width: width, height: height } });
    const scale = Math.min(1, (draft.purpose === 'avatar' ? 600 : 1600) / Math.max(width, height));
    if (scale < 1) { await pixel.scale(scale, scale); }
    return pixel;
  } catch(error) { pixel?.release(); throw new Error((error as Error).message || '图片裁剪失败，请重新选择'); } finally { source.release(); }
}

export async function packImage(pixel: image.PixelMap): Promise<ArrayBuffer> {
  const packer = image.createImagePacker();
  try { return await packer.packing(pixel, { format: 'image/jpeg', quality: 88 }); }
  finally { packer.release(); }
}

export async function solidCover(color: string): Promise<ArrayBuffer> {
  if (!COVER_COLORS.some(item => item.value === color)) { throw new Error('请选择一种背景颜色'); }
  const rgba = new Uint8Array(160 * 120 * 4);
  const red = parseInt(color.slice(1, 3), 16), green = parseInt(color.slice(3, 5), 16), blue = parseInt(color.slice(5, 7), 16);
  for (let i = 0; i < rgba.length; i += 4) { rgba[i] = red; rgba[i + 1] = green; rgba[i + 2] = blue; rgba[i + 3] = 255; }
  // Source buffers default to BGRA even when the output PixelMap is RGBA.
  const pixel = await image.createPixelMap(rgba.buffer, { editable: false, srcPixelFormat: image.PixelMapFormat.RGBA_8888, pixelFormat: image.PixelMapFormat.RGBA_8888, size: { width: 160, height: 120 } });
  try { return await packImage(pixel); } finally { pixel.release(); }
}
