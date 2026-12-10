import { SAFE_AVATAR_RE } from '../constants/game';

export async function compressAvatarFile(file: File): Promise<string> {
  const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
  if (!allowedTypes.has(file.type)) {
    throw new Error('仅支持 PNG / JPEG / WebP 格式图片');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('原始图片不能超过 5MB');
  }

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('浏览器不支持头像裁剪');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('图片读取失败'));
      image.src = objectUrl;
    });
    const side = Math.min(img.width, img.height);
    const sx = Math.floor((img.width - side) / 2);
    const sy = Math.floor((img.height - side) / 2);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, 128, 128);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    if (!SAFE_AVATAR_RE.test(dataUrl) || dataUrl.length > 100000) {
      throw new Error('头像压缩后仍超过限制，请更换小尺寸图片');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
