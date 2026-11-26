export type BrandingKind = "logo_url" | "login_bg_url";
export const IMAGE_LIMITS = { logo_url: 384, login_bg_url: 1920 } as const;
export const IMAGE_PREFIX = "ssms-image:";

export function imageDimensions(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function brandingImageKey(schoolId: string, kind: BrandingKind, uuid: string): string {
  return `${IMAGE_PREFIX}${encodeURIComponent(schoolId)}:${kind}:${uuid}`;
}

export function ownsBrandingImage(reference: string, schoolId: string, kind: BrandingKind): boolean {
  return reference.startsWith(`${IMAGE_PREFIX}${encodeURIComponent(schoolId)}:${kind}:`);
}

export function isDisplayImage(value: string): boolean {
  return /^https:\/\//i.test(value) || /^data:image\/(webp|jpeg|png);base64,/i.test(value);
}