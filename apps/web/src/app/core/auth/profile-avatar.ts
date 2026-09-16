export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

const AVATAR_EXTENSION_BY_MIME: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function getAvatarValidationError(file: File): string | null {
  if (!AVATAR_EXTENSION_BY_MIME[file.type]) {
    return 'La foto debe ser JPG, PNG o WEBP.';
  }
  if (file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
    return 'La foto debe pesar como máximo 5 MB.';
  }
  return null;
}

export function buildAvatarPath(userId: string, mimeType: string): string {
  const extension = AVATAR_EXTENSION_BY_MIME[mimeType];
  if (!extension) {
    throw new Error('La foto debe ser JPG, PNG o WEBP.');
  }
  return `${userId}/avatar.${extension}`;
}

export function isOwnedAvatarPath(userId: string, avatarPath: string): boolean {
  return new RegExp(`^${escapeRegExp(userId)}/avatar\\.(?:jpg|png|webp)$`).test(avatarPath);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
