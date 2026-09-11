/**
 * Strict shadow policy: default NO shadow.
 * Elevation is permitted only for actual modal/popover overlays.
 */
export const shadows = {
  none: 'none',
  sm: 'none',
  md: 'none',
  lg: 'none',
  elevation: '0 4px 12px rgba(17, 24, 39, 0.12)', /* allowed-elevation: modals and floating overlays only */
} as const;

