import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ImagePickerAsset, ImagePickerResult } from 'expo-image-picker';
import { pickReceipt } from './receiptPicker.ts';

function scanner(result: string | null) {
  return {
    async scanAsync() { return result; },
    async getPendingScanAsync() { return null; },
  };
}

const photo: ImagePickerAsset = {
  uri: 'file:///cache/receipt.jpg', width: 900, height: 1500, type: 'image', mimeType: 'image/jpeg',
};
const success: ImagePickerResult = { canceled: false, assets: [photo] };

function picker() {
  return {
    async requestCameraPermissionsAsync() { return { granted: true, canAskAgain: true }; },
    async launchCameraAsync() { return success; },
    async launchImageLibraryAsync() { return success; },
    async getPendingResultAsync() { return null; },
  };
}

test('gallery works without asking for camera permission', async () => {
  const result = await pickReceipt({
    ...picker(),
    async requestCameraPermissionsAsync() { throw new Error('No permission expected'); },
  }, 'gallery');
  assert.deepEqual(result, { kind: 'selected', uri: photo.uri });
});

test('a denied camera never launches and settings are offered only if needed', async () => {
  for (const canAskAgain of [true, false]) {
    let launched = false;
    const result = await pickReceipt({
      ...picker(),
      async requestCameraPermissionsAsync() { return { granted: false, canAskAgain }; },
      async launchCameraAsync() { launched = true; return success; },
    }, 'camera');
    assert.equal(launched, false);
    assert.equal(result.kind, 'error');
    assert.equal(result.showSettings, !canAskAgain);
  }
});

test('retaking uses the camera and canceling preserves the current selection', async () => {
  const result = await pickReceipt({
    ...picker(),
    async launchCameraAsync() { return { canceled: true, assets: null }; },
  }, 'camera');
  assert.equal(result.kind, 'unchanged');
  assert.deepEqual(await pickReceipt(picker(), 'camera'), { kind: 'selected', uri: photo.uri });
});

test('Android recovery accepts a pending photo and ignores an empty result', async () => {
  assert.equal((await pickReceipt(picker(), 'recover')).kind, 'unchanged');
  const result = await pickReceipt({
    ...picker(), async getPendingResultAsync() { return success; },
  }, 'recover');
  assert.deepEqual(result, { kind: 'selected', uri: photo.uri });
});

test('remote, missing and non-image results never become previews', async () => {
  for (const assets of [[], [{ ...photo, uri: 'https://example.org/photo' }],
    [{ ...photo, type: 'video' as const }], [{ ...photo, mimeType: 'text/plain' }]]) {
    const result = await pickReceipt({
      ...picker(), async launchImageLibraryAsync() { return { canceled: false, assets }; },
    }, 'gallery');
    assert.equal(result.kind, 'error');
  }
});

test('native failures do not expose the file path', async () => {
  const failed = {
    ...picker(),
    async launchCameraAsync() { throw new Error(photo.uri); },
    async getPendingResultAsync() { return { code: 'FAILED', message: photo.uri }; },
  };
  for (const source of ['camera', 'recover'] as const) {
    const result = await pickReceipt(failed, source);
    assert.equal(result.kind, 'error');
    assert.ok(!result.message.includes(photo.uri));
  }
});

test('scanning returns a local JPEG without requesting the fallback camera', async () => {
  const cameraCalls: string[] = [];
  const platform = {
    ...picker(),
    async requestCameraPermissionsAsync() {
      cameraCalls.push('requested');
      return { granted: false, canAskAgain: false };
    },
  };
  for (const uri of [photo.uri, 'content://scanner.provider/scans/1.jpg']) {
    assert.deepEqual(await pickReceipt(platform, 'scanner', scanner(uri)), { kind: 'selected', uri });
  }
  assert.deepEqual(cameraCalls, []);
});

test('canceling a rescan keeps the existing selection and never opens the fallback camera', async () => {
  assert.deepEqual(await pickReceipt(picker(), 'scanner', scanner(null)), { kind: 'unchanged' });
});

test('unavailable scanner, invalid results and native exceptions leave manual sources usable', async () => {
  for (const native of [null, scanner(''), scanner('https://example.org/private.jpg'),
    scanner('content:///missing-authority'), scanner('file://server/path'),
    { ...scanner(null), async scanAsync() { throw new Error(photo.uri); } }]) {
    const result = await pickReceipt(picker(), 'scanner', native);
    assert.equal(result.kind, 'error');
    assert.ok(!result.message.includes(photo.uri));
    for (const source of ['camera', 'gallery'] as const) {
      assert.deepEqual(await pickReceipt(picker(), source, native), { kind: 'selected', uri: photo.uri });
    }
  }
});

test('recovery consumes a pending scan without launching another scan, then checks the picker', async () => {
  let pending: string | null = 'content://scanner.provider/recovered.jpg';
  const native = {
    async scanAsync() { throw new Error('Unexpected launch'); },
    async getPendingScanAsync() {
      const result = pending;
      pending = null;
      return result;
    },
  };
  const platform = { ...picker(), async getPendingResultAsync() { return success; } };
  const uri = pending;
  assert.deepEqual(await pickReceipt(platform, 'recover', native), { kind: 'selected', uri });
  assert.deepEqual(await pickReceipt(platform, 'recover', native), { kind: 'selected', uri: photo.uri });
});
