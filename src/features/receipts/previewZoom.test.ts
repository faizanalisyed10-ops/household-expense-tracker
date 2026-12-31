import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fit, trackPhoto, zoomPhoto } from './previewZoom.ts';

const frame = { width: 300, height: 400 };

test('lifting either finger after a pinch continues the drag without jumping', () => {
  const left = { id: 4, x: 100, y: 200 };
  const right = { id: 9, x: 200, y: 200 };
  const start = trackPhoto([left, right], null, fit, frame, frame);
  const spread = [{ ...left, x: 50 }, { ...right, x: 250 }];
  const pinch = trackPhoto(spread, start.anchor, fit, frame, frame);
  assert.deepEqual(pinch.zoom, { scale: 2, x: 0, y: 0 });
  for (const finger of spread) {
    const lift = trackPhoto([finger], pinch.anchor, pinch.zoom, frame, frame);
    assert.deepEqual(lift.zoom, pinch.zoom);
    const drag = trackPhoto([{ ...finger, y: 175 }], lift.anchor, lift.zoom, frame, frame);
    assert.deepEqual(drag.zoom, { scale: 2, x: 0, y: -25 });
    const next = trackPhoto([finger, { id: 8, x: 150, y: 80 }], drag.anchor, drag.zoom, frame, frame);
    assert.deepEqual(next.zoom, drag.zoom);
  }
});

test('repeated pinch samples and reversed finger order do not accumulate movement', () => {
  const a = { id: 1, x: 70, y: 100 };
  const b = { id: 2, x: 170, y: 100 };
  const start = trackPhoto([a, b], null, fit, frame, frame);
  const end = [{ ...b, x: 260 }, { ...a, x: 60 }];
  const moved = trackPhoto(end, start.anchor, fit, frame, frame);
  assert.deepEqual(moved.zoom, { scale: 2, x: 70, y: 100 });
  assert.deepEqual(trackPhoto(end, moved.anchor, moved.zoom, frame, frame).zoom, moved.zoom);
  assert.deepEqual(trackPhoto([a, b], moved.anchor, moved.zoom, frame, frame).zoom, fit);
});

test('an extra finger or nearly overlapping touches pause zoom until a fresh anchor', () => {
  const a = { id: 1, x: 80, y: 80 };
  const b = { id: 2, x: 81, y: 80 };
  const c = { id: 3, x: 240, y: 240 };
  const zoom = { ...fit, scale: 2 };
  const start = trackPhoto([a, c], null, zoom, frame, frame);
  for (const touches of [[], [a, b], [a, b, c]]) {
    const paused = trackPhoto(touches, start.anchor, zoom, frame, frame);
    assert.equal(paused.anchor, null);
    assert.deepEqual(trackPhoto([c], paused.anchor, paused.zoom, frame, frame).zoom, zoom);
  }
});

test('a pinch keeps the same detail under the moving midpoint', () => {
  const from = { x: 40, y: -60 };
  const to = { x: 50, y: -40 };
  const zoom = zoomPhoto(fit, 2, frame, frame, from, to);
  assert.equal(from.x * zoom.scale + zoom.x, to.x);
  assert.equal(from.y * zoom.scale + zoom.y, to.y);
});

test('both ends of a long receipt are reachable without panning it out of view', () => {
  const long = { width: 600, height: 2400 };
  const top = zoomPhoto(fit, 2, frame, long, fit, { x: 500, y: 800 });
  assert.deepEqual(top, { x: 0, y: 200, scale: 2 });
  const bottom = zoomPhoto(top, 2, frame, long, fit, { x: -500, y: -900 });
  assert.deepEqual(bottom, { x: 0, y: -200, scale: 2 });
});

test('wide photos stay centered vertically, and zooming out restores the whole image', () => {
  const wide = { width: 2400, height: 400 };
  const zoom = zoomPhoto(fit, 10, frame, wide, fit, { x: 1000, y: 200 });
  assert.deepEqual(zoom, { x: 750, y: 0, scale: 6 });
  assert.deepEqual(zoomPhoto(zoom, 0.5, frame, wide), fit);
});
