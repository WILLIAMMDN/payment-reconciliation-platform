/**
 * Canonical visual design colors.
 * Source of truth: docs/design/UI-RULES.md
 * Friendly Precision — Light Only
 */
export const colors = {
  primary: '#255DFF',
  action: '#B8FF00', // Action Lime: strictly action/accent, NEVER success
  ink: '#111827',
  slate: '#526078',
  canvas: '#F7F9FC',
  surface: '#FFFFFF',
  border: '#D6DDE8',
  success: '#16803A',
  warning: '#B76A00',
  danger: '#C93636',
  info: '#1769D2',
} as const;

export type ColorToken = keyof typeof colors;
