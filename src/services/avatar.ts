import { SAFE_AVATAR_RE } from '../constants/game';

export type AllowedAvatarMime = 'image/png' | 'image/jpeg' | 'image/webp';

const MAX_AVATAR_FILE_BYTES = 5 * 1024 * 1024;
const AVATAR_SIZE = 128;
const MAX_AVATAR_DATA_URL_LEN = 100000;
const AVATAR_BG_COLOR = '#12141b';

/**
 * 通过文件头魔数识别真实的图像 MIME 类型，避免依赖可能缺失或不准确的 file.type。
 */
export function detectImageMimeFromBytes(bytes: Uint8Array): AllowedAvatarMime | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return 'image/webp';
  }
  return null;
}

async function readFileHeaderBytes(file: Blob): Promise<Uint8Array> {
  const slice = file.slice(0, 12);
  if (typeof slice.arrayBuffer === 'function') {
    return new Uint8Array(await slice.arrayBuffer());
  }
  const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error('图片读取失败，请确认文件未损坏'));
      }
    };
    reader.onerror = () => reject(new Error('图片读取失败，请确认文件未损坏'));
    reader.readAsArrayBuffer(slice);
  });
  return new Uint8Array(buf);
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
        resolve(reader.result);
      } else {
        reject(new Error('图片读取失败，请确认文件未损坏'));
      }
    };
    reader.onerror = () => reject(new Error('图片读取失败，请确认文件未损坏'));
    reader.readAsDataURL(blob);
  });
}

function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      if (width > 0 && height > 0) {
        resolve(image);
      } else {
        reject(new Error('图片读取失败，请确认文件未损坏'));
      }
    };
    image.onerror = () => reject(new Error('图片读取失败，请确认文件未损坏'));
    image.src = dataUrl;
  });
}

function drawCroppedSquare(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  width: number,
  height: number
): void {
  // 与 Avatar 组件背景保持一致，避免透明 PNG / WebP 转 JPEG 时出现纯黑底色
  ctx.fillStyle = AVATAR_BG_COLOR;
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
  const side = Math.min(width, height);
  const sx = Math.floor((width - side) / 2);
  const sy = Math.floor((height - side) / 2);
  ctx.drawImage(source, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
}

/**
 * 读取、校验并裁剪压缩玩家上传的本地头像文件为 128x128 JPEG Data URL。
 */
export async function compressAvatarFile(file: File): Promise<string> {
  if (!file || file.size <= 0) {
    throw new Error('图片文件为空，请重新选择');
  }
  if (file.size > MAX_AVATAR_FILE_BYTES) {
    throw new Error('原始图片不能超过 5MB');
  }

  const headerBytes = await readFileHeaderBytes(file);
  const detectedMime = detectImageMimeFromBytes(headerBytes);
  if (!detectedMime) {
    throw new Error('仅支持 PNG / JPEG / WebP 格式图片');
  }

  // 部分环境（如微信转发图、无后缀图或 image/jpg）file.type 可能不准确，统一归一化后再解码
  const normalizedBlob = file.type === detectedMime ? file : new Blob([file], { type: detectedMime });

  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('浏览器不支持头像裁剪');
  }

  let drawn = false;
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(normalizedBlob);
      try {
        if (bitmap.width > 0 && bitmap.height > 0) {
          drawCroppedSquare(ctx, bitmap, bitmap.width, bitmap.height);
          drawn = true;
        }
      } finally {
        if (typeof bitmap.close === 'function') {
          bitmap.close();
        }
      }
    } catch {
      // 主路径不可用或解码失败时自动回退至 FileReader data URL + Image 路径
    }
  }

  if (!drawn) {
    const rawDataUrl = await readBlobAsDataUrl(normalizedBlob);
    const img = await loadImageFromDataUrl(rawDataUrl);
    drawCroppedSquare(ctx, img, img.naturalWidth || img.width, img.naturalHeight || img.height);
  }

  let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
  if (dataUrl.length > MAX_AVATAR_DATA_URL_LEN) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.68);
  }
  if (!SAFE_AVATAR_RE.test(dataUrl) || dataUrl.length > MAX_AVATAR_DATA_URL_LEN) {
    throw new Error('头像压缩后仍超过限制，请更换小尺寸图片');
  }
  return dataUrl;
}
