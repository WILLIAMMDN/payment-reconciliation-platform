/**
 * Client-side mirrors of the backend's business branding validation rules.
 * These exist only for immediate form feedback; the API remains the
 * authoritative validator and re-checks every field server-side.
 */

export const MAX_DISPLAY_NAME_LENGTH = 200;
export const MAX_FOOTER_TEXT_LENGTH = 240;
export const MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024;
export const ALLOWED_LOGO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

export function isValidHexColor(value: string): boolean {
  return value === '' || HEX_COLOR_PATTERN.test(value.trim());
}

export function isAllowedLogoMimeType(mimeType: string): boolean {
  return (ALLOWED_LOGO_MIME_TYPES as readonly string[]).includes(mimeType);
}

export interface BusinessBrandingFieldErrors {
  displayName?: string;
  primaryColor?: string;
  secondaryColor?: string;
  receiptFooterText?: string;
}

export function validateBrandingForm(value: {
  displayName: string;
  primaryColor: string;
  secondaryColor: string;
  receiptFooterText: string;
}): BusinessBrandingFieldErrors {
  const errors: BusinessBrandingFieldErrors = {};

  if (value.displayName.trim().length > MAX_DISPLAY_NAME_LENGTH) {
    errors.displayName = `El nombre no puede exceder ${MAX_DISPLAY_NAME_LENGTH} caracteres.`;
  }
  if (!isValidHexColor(value.primaryColor)) {
    errors.primaryColor = 'Usa un color hexadecimal válido, por ejemplo #255DFF.';
  }
  if (!isValidHexColor(value.secondaryColor)) {
    errors.secondaryColor = 'Usa un color hexadecimal válido, por ejemplo #B8FF00.';
  }
  if (value.receiptFooterText.trim().length > MAX_FOOTER_TEXT_LENGTH) {
    errors.receiptFooterText = `El texto no puede exceder ${MAX_FOOTER_TEXT_LENGTH} caracteres.`;
  }

  return errors;
}
