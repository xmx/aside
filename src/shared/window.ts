import type { WindowWidth } from './types';

/**
 * Panel window presets. Width is the point of the setting; height is only a
 * starting point (the browser clamps it to the screen, and the window can be
 * resized by hand).
 */
export const WINDOW_SIZES: Record<WindowWidth, { width: number; height: number }> = {
  compact: { width: 360, height: 720 },
  default: { width: 440, height: 860 },
  wide: { width: 620, height: 900 },
};

export const WIDTH_OPTIONS: Array<{ value: WindowWidth; label: string }> = [
  { value: 'compact', label: '紧凑' },
  { value: 'default', label: '默认' },
  { value: 'wide', label: '宽松' },
];

export function isWindowWidth(value: unknown): value is WindowWidth {
  return value === 'compact' || value === 'default' || value === 'wide';
}