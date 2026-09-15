import {
  isAllowedLogoMimeType,
  isValidHexColor,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_FOOTER_TEXT_LENGTH,
  validateBrandingForm,
} from './business-branding-validation';

describe('isValidHexColor', () => {
  it('accepts a well-formed 6-digit hex color', () => {
    expect(isValidHexColor('#255DFF')).toBe(true);
  });

  it('accepts an empty string (means "not set")', () => {
    expect(isValidHexColor('')).toBe(true);
  });

  it.each(['255DFF', '#25F', '#255DFFAA', 'rgb(1,2,3)', 'red', '<script>'])(
    'rejects %s',
    (value) => {
      expect(isValidHexColor(value)).toBe(false);
    }
  );
});

describe('isAllowedLogoMimeType', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp'])('allows %s', (mime) => {
    expect(isAllowedLogoMimeType(mime)).toBe(true);
  });

  it.each(['image/svg+xml', 'application/pdf', 'text/html'])('rejects %s', (mime) => {
    expect(isAllowedLogoMimeType(mime)).toBe(false);
  });
});

describe('validateBrandingForm', () => {
  const validForm = {
    displayName: 'Botica Central',
    primaryColor: '#255DFF',
    secondaryColor: '#B8FF00',
    receiptFooterText: 'Gracias por su compra',
  };

  it('returns no errors for a fully valid form', () => {
    expect(validateBrandingForm(validForm)).toEqual({});
  });

  it('returns no errors for an all-blank (empty/default) form', () => {
    expect(
      validateBrandingForm({
        displayName: '',
        primaryColor: '',
        secondaryColor: '',
        receiptFooterText: '',
      })
    ).toEqual({});
  });

  it('flags a display name over the length limit', () => {
    const errors = validateBrandingForm({
      ...validForm,
      displayName: 'x'.repeat(MAX_DISPLAY_NAME_LENGTH + 1),
    });
    expect(errors.displayName).toBeTruthy();
  });

  it('flags an invalid primary color', () => {
    const errors = validateBrandingForm({ ...validForm, primaryColor: 'not-a-color' });
    expect(errors.primaryColor).toBeTruthy();
  });

  it('flags an invalid secondary color independently from primary', () => {
    const errors = validateBrandingForm({ ...validForm, secondaryColor: 'nope' });
    expect(errors.secondaryColor).toBeTruthy();
    expect(errors.primaryColor).toBeUndefined();
  });

  it('flags footer text over the length limit', () => {
    const errors = validateBrandingForm({
      ...validForm,
      receiptFooterText: 'x'.repeat(MAX_FOOTER_TEXT_LENGTH + 1),
    });
    expect(errors.receiptFooterText).toBeTruthy();
  });
});
