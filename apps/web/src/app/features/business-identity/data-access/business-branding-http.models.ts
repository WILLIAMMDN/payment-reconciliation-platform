export type LogoMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

/**
 * Backend wire DTO for the current logo: GET/PATCH/POST /api/v1/business-branding*
 * `url` is a short-lived signed URL, re-issued on every read. Never cache it.
 */
export interface BusinessLogoResponseDto {
  readonly url: string;
  readonly mime_type: string;
  readonly size_bytes: number;
  readonly uploaded_at: string;
}

/**
 * Backend wire DTO for the active business's visual identity.
 */
export interface BusinessBrandingResponseDto {
  readonly business_id: string;
  readonly display_name: string | null;
  readonly primary_color: string | null;
  readonly secondary_color: string | null;
  readonly receipt_footer_text: string | null;
  readonly logo: BusinessLogoResponseDto | null;
  readonly created_at: string | null;
  readonly updated_at: string | null;
}

/**
 * Clean frontend domain model for the active business's visual identity.
 */
export interface BusinessBranding {
  readonly businessId: string;
  readonly displayName: string | null;
  readonly primaryColor: string | null;
  readonly secondaryColor: string | null;
  readonly receiptFooterText: string | null;
  readonly logo: BusinessLogo | null;
  readonly updatedAt: string | null;
}

export interface BusinessLogo {
  readonly url: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly uploadedAt: string;
}

/**
 * PATCH /api/v1/business-branding payload. Only include a key to change it;
 * omitting a key preserves its current value, `null` explicitly clears it.
 */
export interface BusinessBrandingUpdateRequestDto {
  display_name?: string | null;
  primary_color?: string | null;
  secondary_color?: string | null;
  receipt_footer_text?: string | null;
}

/**
 * Editable form fields, always fully populated (never partial) in the UI layer.
 */
export interface BusinessBrandingFormValue {
  displayName: string;
  primaryColor: string;
  secondaryColor: string;
  receiptFooterText: string;
}

export interface LogoUploadIntentRequestDto {
  readonly mime_type: LogoMimeType;
  readonly size_bytes: number;
}

export interface LogoUploadIntentResponseDto {
  readonly storage_key: string;
  readonly upload_url: string;
  readonly expires_at: string;
  readonly required_headers: Record<string, string>;
}

export interface LogoFinalizeRequestDto {
  readonly storage_key: string;
  readonly sha256: string;
  readonly mime_type: LogoMimeType;
  readonly size_bytes: number;
}

export function mapBusinessBrandingResponse(dto: BusinessBrandingResponseDto): BusinessBranding {
  return {
    businessId: dto.business_id,
    displayName: dto.display_name,
    primaryColor: dto.primary_color,
    secondaryColor: dto.secondary_color,
    receiptFooterText: dto.receipt_footer_text,
    logo: dto.logo
      ? {
          url: dto.logo.url,
          mimeType: dto.logo.mime_type,
          sizeBytes: dto.logo.size_bytes,
          uploadedAt: dto.logo.uploaded_at,
        }
      : null,
    updatedAt: dto.updated_at,
  };
}

export function toFormValue(branding: BusinessBranding | null): BusinessBrandingFormValue {
  return {
    displayName: branding?.displayName ?? '',
    primaryColor: branding?.primaryColor ?? '',
    secondaryColor: branding?.secondaryColor ?? '',
    receiptFooterText: branding?.receiptFooterText ?? '',
  };
}

/**
 * Build a minimal PATCH payload containing only fields that actually changed
 * from the last saved snapshot, so an untouched field is never clobbered.
 * A field cleared back to blank is sent explicitly as `null`.
 */
export function buildUpdateRequest(
  current: BusinessBrandingFormValue,
  saved: BusinessBrandingFormValue
): BusinessBrandingUpdateRequestDto {
  const payload: BusinessBrandingUpdateRequestDto = {};
  if (current.displayName !== saved.displayName) {
    payload.display_name = current.displayName.trim() || null;
  }
  if (current.primaryColor !== saved.primaryColor) {
    payload.primary_color = current.primaryColor.trim() || null;
  }
  if (current.secondaryColor !== saved.secondaryColor) {
    payload.secondary_color = current.secondaryColor.trim() || null;
  }
  if (current.receiptFooterText !== saved.receiptFooterText) {
    payload.receipt_footer_text = current.receiptFooterText.trim() || null;
  }
  return payload;
}
