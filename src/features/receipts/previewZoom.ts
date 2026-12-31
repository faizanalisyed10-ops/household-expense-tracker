export type Size = { width: number; height: number };
type Point = { x: number; y: number };
export type Zoom = Point & { scale: number };

export const fit = { x: 0, y: 0, scale: 1 };
export const maxScale = 6;

// Coordinates are relative to the center of the preview. Keep the point
// between the fingers under that midpoint as the fingers move apart.
export function zoomPhoto(
  current: Zoom, requestedScale: number, frame: Size, image: Size,
  from: Point = fit, to: Point = from,
): Zoom {
  'worklet';
  const scale = Math.min(maxScale, Math.max(1, requestedScale));
  if (scale === 1) return fit;
  const ratio = scale / current.scale;
  const fittedScale = Math.min(frame.width / image.width, frame.height / image.height);

  function offset(axis: 'x' | 'y', dimension: 'width' | 'height') {
    const position = to[axis] + (current[axis] - from[axis]) * ratio;
    // A narrow receipt stays centered until it fills the available width.
    const limit = (image[dimension] * fittedScale * scale - frame[dimension]) / 2;
    if (limit <= 0) return 0;
    return Math.min(limit, Math.max(-limit, position));
  }

  return { x: offset('x', 'width'), y: offset('y', 'height'), scale };
}

type Touch = Point & { id: number };
export type Anchor = { first: number; second?: number; center: Point; distance: number; zoom: Zoom };

// Keep the same baseline throughout a pinch. Each change in the active fingers
// starts a new gesture from the image's current position.
export function trackPhoto(
  touches: readonly Touch[], anchor: Anchor | null, zoom: Zoom, frame: Size, image: Size,
): { anchor: Anchor | null; zoom: Zoom } {
  'worklet';
  if (touches.length < 1 || touches.length > 2) return { anchor: null, zoom };
  const [a, b] = touches;
  const first = b ? Math.min(a.id, b.id) : a.id;
  const second = b ? Math.max(a.id, b.id) : undefined;
  const center = {
    x: (a.x + (b?.x ?? a.x) - frame.width) / 2,
    y: (a.y + (b?.y ?? a.y) - frame.height) / 2,
  };
  const distance = b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  if (b && distance < 12) return { anchor: null, zoom };
  if (!anchor || anchor.first !== first || anchor.second !== second) {
    return { anchor: { first, second, center, distance, zoom }, zoom };
  }
  if (!b) {
    // Update the pan origin at each step so reversing at an edge responds immediately.
    const next = zoomPhoto(zoom, zoom.scale, frame, image, anchor.center, center);
    return { anchor: { first, center, distance, zoom: next }, zoom: next };
  }
  const scale = anchor.zoom.scale * distance / anchor.distance;
  return { anchor, zoom: zoomPhoto(anchor.zoom, scale, frame, image, anchor.center, center) };
}
