/**
 * 8px spacing grid scale.
 * Touch targets must be at least 44px.
 */
export const spacing = {
  0: '0px',
  0.5: '4px',
  1: '8px',
  1.5: '12px',
  2: '16px',
  2.5: '20px',
  3: '24px',
  4: '32px',
  5: '40px',
  6: '48px',
  8: '64px',
} as const;

export const touchTarget = {
  minHeight: '44px',
  minWidth: '44px',
} as const;
