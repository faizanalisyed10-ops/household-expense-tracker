import type * as ImagePicker from 'expo-image-picker';

export type Source = 'scanner' | 'camera' | 'gallery';
export type ReceiptScanner = {
  photoQualityAsync?(uri: string): Promise<import('./photoQuality').PhotoMetrics | null>;
  scanAsync(): Promise<string | null>;
  getPendingScanAsync(): Promise<string | null>;
};
export type Selection =
  | { kind: 'selected'; uri: string }
  | { kind: 'unchanged' }
  | { kind: 'error'; message: string; showSettings?: boolean };

// Only the picker methods used by this screen need a native implementation.
type Picker = Pick<typeof ImagePicker,
  'launchCameraAsync' | 'launchImageLibraryAsync' | 'getPendingResultAsync'
> & {
  requestCameraPermissionsAsync(): Promise<Pick<ImagePicker.CameraPermissionResponse, 'granted' | 'canAskAgain'>>;
};

function selectionFrom(result: Awaited<ReturnType<Picker['getPendingResultAsync']>>): Selection {
  if (!result) return { kind: 'unchanged' };
  if ('code' in result) {
    return { kind: 'error', message: 'Couldn’t recover the photo. Please try again.' };
  }
  if (result.canceled) return { kind: 'unchanged' };

  const asset = result.assets?.[0];
  // Never forward a remote URL to Image. Android's picker returns a local URI.
  if (!asset || !/^file:\/\/\/[^\s]/.test(asset.uri) ||
      (asset.type != null && asset.type !== 'image') ||
      (asset.mimeType != null && !asset.mimeType.startsWith('image/'))) {
    return { kind: 'error', message: 'Choose a photo from this device.' };
  }
  return { kind: 'selected', uri: asset.uri };
}

async function scanReceipt(scanner: ReceiptScanner, recover: boolean): Promise<Selection> {
  try {
    const uri = await (recover ? scanner.getPendingScanAsync() : scanner.scanAsync());
    if (uri === null) return { kind: 'unchanged' };
    if (typeof uri === 'string' && /^(?:file:\/\/\/[^/\s]|content:\/\/[^/\s]+\/[^\s])/.test(uri)) {
      return { kind: 'selected', uri };
    }
  } catch {
    // Keep native exceptions and file paths out of the UI and logs.
  }
  return { kind: 'error', message: 'Scan unavailable. Try again, take a photo or choose one from your gallery.' };
}

export async function pickReceipt(
  picker: Picker, source: Source | 'recover', scanner: ReceiptScanner | null = null,
): Promise<Selection> {
  if (source === 'scanner') {
    return scanner ? scanReceipt(scanner, false)
      : { kind: 'error', message: 'Scanning isn’t available here. Take a photo or choose one from your gallery.' };
  }
  try {
    if (source === 'recover') {
      if (scanner) {
        const pending = await scanReceipt(scanner, true);
        if (pending.kind !== 'unchanged') return pending;
      }
      return selectionFrom(await picker.getPendingResultAsync());
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: 'images', allowsEditing: false };
    if (source === 'gallery') {
      return selectionFrom(await picker.launchImageLibraryAsync(options));
    }

    const permission = await picker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      return {
        kind: 'error',
        message: permission.canAskAgain
          ? 'Allow camera access to take a photo, or choose one from your gallery.'
          : 'Enable camera access in settings, or choose a photo from your gallery.',
        showSettings: !permission.canAskAgain,
      };
    }
    return selectionFrom(await picker.launchCameraAsync(options));
  } catch {
    return { kind: 'error', message: 'Couldn’t open the photo. Try again or choose another image.' };
  }
}
