import {
  BusinessBrandingResponseDto,
  buildUpdateRequest,
  mapBusinessBrandingResponse,
  toFormValue,
} from './business-branding-http.models';

describe('mapBusinessBrandingResponse', () => {
  it('maps an empty/default branding response', () => {
    const dto: BusinessBrandingResponseDto = {
      business_id: 'b1',
      display_name: null,
      primary_color: null,
      secondary_color: null,
      receipt_footer_text: null,
      logo: null,
      created_at: null,
      updated_at: null,
    };

    const domain = mapBusinessBrandingResponse(dto);

    expect(domain.displayName).toBeNull();
    expect(domain.logo).toBeNull();
  });

  it('maps a fully populated branding response including logo metadata', () => {
    const dto: BusinessBrandingResponseDto = {
      business_id: 'b1',
      display_name: 'Botica Central',
      primary_color: '#255DFF',
      secondary_color: '#B8FF00',
      receipt_footer_text: 'Gracias por su compra',
      logo: {
        url: 'https://minio.local/signed-url',
        mime_type: 'image/png',
        size_bytes: 2048,
        uploaded_at: '2026-01-01T00:00:00Z',
      },
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-02T00:00:00Z',
    };

    const domain = mapBusinessBrandingResponse(dto);

    expect(domain.displayName).toBe('Botica Central');
    expect(domain.logo).toEqual({
      url: 'https://minio.local/signed-url',
      mimeType: 'image/png',
      sizeBytes: 2048,
      uploadedAt: '2026-01-01T00:00:00Z',
    });
  });
});

describe('toFormValue', () => {
  it('returns blank strings for a null branding (empty/default state)', () => {
    expect(toFormValue(null)).toEqual({
      displayName: '',
      primaryColor: '',
      secondaryColor: '',
      receiptFooterText: '',
    });
  });

  it('converts null domain fields to blank strings, not the literal "null"', () => {
    const form = toFormValue({
      businessId: 'b1',
      displayName: null,
      primaryColor: '#255DFF',
      secondaryColor: null,
      receiptFooterText: null,
      logo: null,
      updatedAt: null,
    });

    expect(form.displayName).toBe('');
    expect(form.primaryColor).toBe('#255DFF');
    expect(form.secondaryColor).toBe('');
  });
});

describe('buildUpdateRequest', () => {
  const saved = {
    displayName: 'Botica Central',
    primaryColor: '#255DFF',
    secondaryColor: '',
    receiptFooterText: '',
  };

  it('returns an empty payload when nothing changed', () => {
    expect(buildUpdateRequest(saved, saved)).toEqual({});
  });

  it('includes only the fields that changed', () => {
    const edited = { ...saved, displayName: 'Nueva Botica' };
    expect(buildUpdateRequest(edited, saved)).toEqual({ display_name: 'Nueva Botica' });
  });

  it('sends null to explicitly clear a field back to blank', () => {
    const edited = { ...saved, primaryColor: '' };
    expect(buildUpdateRequest(edited, saved)).toEqual({ primary_color: null });
  });

  it('trims whitespace before sending', () => {
    const edited = { ...saved, displayName: '  Botica Norte  ' };
    expect(buildUpdateRequest(edited, saved)).toEqual({ display_name: 'Botica Norte' });
  });

  it('includes every changed field together', () => {
    const edited = {
      displayName: 'Botica Norte',
      primaryColor: '#000000',
      secondaryColor: '#FFFFFF',
      receiptFooterText: 'Gracias',
    };
    expect(buildUpdateRequest(edited, saved)).toEqual({
      display_name: 'Botica Norte',
      primary_color: '#000000',
      secondary_color: '#FFFFFF',
      receipt_footer_text: 'Gracias',
    });
  });
});
