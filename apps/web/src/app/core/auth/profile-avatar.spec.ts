import {
  MAX_AVATAR_BYTES,
  buildAvatarPath,
  getAvatarValidationError,
  isOwnedAvatarPath,
} from './profile-avatar';

describe('profile avatar rules', () => {
  it.each([
    ['image/jpeg', 'jpg'],
    ['image/png', 'png'],
    ['image/webp', 'webp'],
  ])('builds the authenticated user path for %s', (mimeType, extension) => {
    expect(buildAvatarPath('user-a', mimeType)).toBe(`user-a/avatar.${extension}`);
  });

  it('never considers another user path owned by the active user', () => {
    expect(isOwnedAvatarPath('user-a', 'user-a/avatar.jpg')).toBe(true);
    expect(isOwnedAvatarPath('user-a', 'user-b/avatar.jpg')).toBe(false);
  });

  it('rejects files larger than 5 MB', () => {
    const file = new File([new Uint8Array(MAX_AVATAR_BYTES + 1)], 'large.jpg', {
      type: 'image/jpeg',
    });
    expect(getAvatarValidationError(file)).toContain('5 MB');
  });

  it('rejects unsupported MIME types', () => {
    const file = new File(['not an image'], 'avatar.gif', { type: 'image/gif' });
    expect(getAvatarValidationError(file)).toBe('La foto debe ser JPG, PNG o WEBP.');
  });
});
