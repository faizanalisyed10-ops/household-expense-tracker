export type PhotoMetrics = {
  light: number; detail: number; edgeDensity: number; borderDensity: number; shortSide: number;
};

// Advisory only. Paper color, lots of whitespace and full-bleed printing can
// confuse these checks, so a person can always keep the original.
export function photoWarning(metrics?: PhotoMetrics | null) {
  if (!metrics) return '';
  if (metrics.light < 75) return 'This photo looks dark. Try brighter, even lighting.';
  if (metrics.shortSide < 260 || metrics.detail < 5 || metrics.edgeDensity < 0.008) {
    return 'The text may be blurry. Move closer and hold the phone steady.';
  }
  if (metrics.borderDensity > 0.07 && metrics.borderDensity > metrics.edgeDensity * 1.3) {
    return 'Text may be cut off. Check that all four edges and the total are visible.';
  }
  return '';
}
