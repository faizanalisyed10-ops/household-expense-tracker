import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, { FadeIn, FadeInDown, ReduceMotion } from 'react-native-reanimated';
import { Artwork, color, ui, uploadFeedback } from '../design';
import type { SupabaseClient } from '@supabase/supabase-js';
import { File } from 'expo-file-system';
import { imageType, maxBytes, uploadReceipt, type Reservation } from './receiptStorage';
import { requireOptionalNativeModule } from 'expo';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Linking, Pressable, ScrollView, StatusBar, StyleSheet,
  Text, useWindowDimensions, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { pickReceipt, type ReceiptScanner, type Selection, type Source } from './receiptPicker';
import { ReceiptPreview } from './ReceiptPreview';
import { photoWarning } from './photoQuality';

const enter = FadeInDown.duration(270).reduceMotion(ReduceMotion.System);
const appear = FadeIn.duration(250).reduceMotion(ReduceMotion.System);
const scanner = requireOptionalNativeModule<ReceiptScanner>('ReceiptScanner');

export function ReceiptCaptureScreen({ account, onBack, title, destination, onUploading, onDraftChange, visible = true, recover = true }: {
  destination?: { db: SupabaseClient; id: string; name: string; openHistory: () => void; review: (id: string, uri: string) => void };
  account?: React.ReactNode;
  onUploading?: (busy: boolean) => void;
  onDraftChange?: (pending: boolean) => void;
  title?: string;
  onBack?: () => void;
  recover?: boolean;
  visible?: boolean;
}) {
  const [uri, setUri] = useState<string>();
  const [error, setError] = useState<Extract<Selection, { kind: 'error' }>>();
  const [activeSource, setActiveSource] = useState<Source | 'recover' | null>(recover ? 'recover' : null);
  const [stage, setStage] = useState('');
  const [saved, setSaved] = useState(false);
  const [retry, setRetry] = useState(false);
  const [warning, setWarning] = useState('');
  const attempt = useRef<Reservation | null>(null);
  const busy = activeSource !== null || !!stage;
  const picking = useRef(false);
  const { height, width } = useWindowDimensions();

  // Keep an unfinished scan and its upload reservation together across tab changes.
  const pending = !saved && !!uri;
  useEffect(() => { onDraftChange?.(pending); }, [onDraftChange, pending]);

  async function applySelection(result: Selection) {
    if (result.kind === 'selected') {
      attempt.current = null;
      setRetry(false);
      setSaved(false);
      setUri(result.uri);
      setWarning('');
      if (scanner?.photoQualityAsync) {
        setStage('Checking photo…');
        try {
          setWarning(photoWarning(await scanner.photoQualityAsync(result.uri)));
        } catch {
          // Older development builds can still upload and review the image.
        } finally {
          setStage('');
        }
      }
    }
    setError(result.kind === 'error' ? result : undefined);
    setActiveSource(null);
  }

  useEffect(() => {
    // Android can recreate the activity while the system picker is open.
    if (recover) void pickReceipt(ImagePicker, 'recover', scanner).then(applySelection);
  }, [recover]);

  async function choose(source: Source) {
    if (busy || picking.current) return;
    picking.current = true;
    setActiveSource(source);
    setError(undefined);
    const result = await pickReceipt(ImagePicker, source, scanner);
    picking.current = false;
    await applySelection(result);
  }

  function primaryAction() {
    if (!destination || !uri) void choose(scanner ? 'scanner' : 'camera');
    else if (!saved) void upload();
    else if (attempt.current) destination.review(attempt.current.id, uri);
  }

  function discard() {
    attempt.current = null;
    setRetry(false);
    setSaved(false);
    setUri(undefined);
    setError(undefined);
  }

  async function upload() {
    if (!destination || !uri || saved || busy || picking.current) return;
    picking.current = true;
    setError(undefined);
    onUploading?.(true);
    setStage('Checking photo…');
    try {
      const file = new File(uri);
      const bytes = file.size > maxBytes ? null : await file.arrayBuffer();
      if (!bytes || !imageType(bytes)) {
        setError({ kind: 'error', message: 'Choose a JPEG or PNG up to 10 MB.' });
        return;
      }
      await uploadReceipt(destination.db, destination.id, bytes, attempt, setStage);
      setSaved(true);
      if (visible) uploadFeedback();
      if (attempt.current) destination.review(attempt.current.id, uri);
    } catch {
      setRetry(true);
      setError({ kind: 'error', message: 'Could not confirm the upload. Check your connection and try again.' });
    } finally {
      picking.current = false;
      setStage('');
      onUploading?.(false);
    }
  }

  const reviewing = !!(uri && destination);
  const action = reviewing ? saved ? 'Review expense' : retry ? 'Retry upload' : 'Upload & read receipt'
    : scanner ? uri ? 'Scan again' : 'Scan receipt' : uri ? 'Retake photo' : 'Take photo';
  const heading = saved ? 'Receipt saved' : uri ? 'Review receipt' : title ?? 'Scan receipt';

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={s.page}>
      {visible && <StatusBar barStyle="light-content" />}
      <View style={s.header}>
        {onBack ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Close scanner" disabled={busy} onPress={onBack} style={s.close}>
            <Ionicons name="close" size={28} color="white" />
          </Pressable>
        ) : <View style={s.close} />}
        <Text accessibilityRole="header" style={s.title}>{heading}</Text>
        <View style={s.close} />
      </View>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <View style={[s.frame, { minHeight: Math.max(210, height * 0.34) }]}>
          <Animated.View key={uri ?? 'camera'} entering={appear}
            style={[s.image, { width: Math.min(width - 48, 420), minHeight: Math.max(164, height * 0.34 - 46) }]}>
            {uri ? (
              <ReceiptPreview uri={uri} onError={() => {
                setUri(current => current === uri ? undefined : current);
                setSaved(false);
                setError({ kind: 'error', message: 'This image couldn’t be displayed. Choose another photo.' });
              }} />
            ) : (
              <Artwork name="camera" size={Math.min(208, width * 0.5, height * 0.27)} />
            )}
            {(['0deg', '90deg', '270deg', '180deg'] as const).map((rotate, i) => (
              <View key={rotate} pointerEvents="none" style={[s.corner, i < 2 ? { top: 0 } : { bottom: 0 },
                i % 2 ? { right: 0 } : { left: 0 }, { transform: [{ rotate }] }]} />
            ))}
          </Animated.View>
          {busy && (
            <View style={s.loading}>
              <ActivityIndicator size="large" color={color.lime} accessibilityLabel={stage || 'Opening receipt'} />
              {!!stage && <Text accessibilityLiveRegion="polite" style={s.loadingText}>{stage}</Text>}
              {activeSource === 'scanner' && <Text style={s.hint}>First-time setup may take a moment.</Text>}
            </View>
          )}
        </View>
        <SafeAreaView edges={['bottom']} style={s.sheet}>
          <Animated.View key={heading} entering={enter} style={s.controls}>
            {account}
            <View style={ui.row}>
              <Text style={[ui.heading, ui.fill]}>{saved ? 'Uploaded successfully' : uri ? 'Check the details' : 'Add a receipt'}</Text>
              {saved && <Ionicons name="checkmark-circle" size={28} color={color.pine} />}
            </View>
            {!!uri && !saved && !!warning && <View accessibilityLiveRegion="polite">
              <Text style={s.error}>{warning}</Text>
              <Text style={ui.body}>Retake it or continue if the details look clear.</Text>
            </View>}
            <Text style={ui.body}>{saved ? 'Saved to ' + destination?.name + '. Review it to add the purchase to your expenses.'
              : uri && destination ? 'Google Gemini will read this photo. Cover personal and sensitive details first.'
              : uri ? 'Tap the photo to zoom and check that everything is clear.'
              : scanner ? 'Lay your receipt flat. We’ll find the edges for you.' : 'Take a photo or select one from your gallery.'}</Text>
            {!!destination && !saved && (
              <View style={s.destination}>
                <Artwork name="house" size={38} />
                <Text style={[ui.label, ui.fill]}>{destination.name}</Text>
                <Ionicons name="lock-closed-outline" size={18} color={color.muted} />
              </View>
            )}
            {error && (
              <View accessibilityLiveRegion="polite">
                <Text style={s.error}>{error.message}</Text>
                {error.showSettings && (
                  <Pressable accessibilityRole="button" style={s.link} onPress={() => {
                    void Linking.openSettings().catch(() => setError({
                      kind: 'error', message: 'Open Android settings and allow camera access for the app.',
                    }));
                  }}>
                    <Text style={ui.link}>Open settings</Text>
                  </Pressable>
                )}
              </View>
            )}
            <Pressable accessibilityRole="button" disabled={busy}
              onPress={primaryAction}
              style={({ pressed }) => [ui.action, s.primary, pressed && ui.pressed, busy && s.dim]}>
              <Ionicons name={reviewing ? saved ? 'receipt-outline' : 'cloud-upload-outline' : scanner ? 'scan' : 'camera-outline'}
                size={23} color={color.ink} />
              <Text style={ui.label}>{action}</Text>
            </Pressable>
            {saved && destination && <Pressable accessibilityRole="button" onPress={destination.openHistory} style={s.link}>
              <Text style={ui.link}>View receipts</Text>
            </Pressable>}
            <View style={s.sources}>
              {reviewing && scanner && <SourceButton source="scanner" label="Rescan" busy={busy} choose={choose} />}
              {(!!scanner || reviewing) && <SourceButton source="camera" label="Take photo" busy={busy} choose={choose} />}
              <SourceButton source="gallery" label="Gallery" busy={busy} choose={choose} />
            </View>
            {uri && <Pressable accessibilityRole="button" disabled={busy} style={s.link} onPress={discard}>
              <Text style={ui.link}>{saved ? 'Clear preview' : 'Remove photo'}</Text>
            </Pressable>}
            <Text style={s.note}>{destination
              ? 'In your household, only you and the owner can view this photo.'
              : 'Local preview only. This photo stays on your phone.'}</Text>
          </Animated.View>
        </SafeAreaView>
      </ScrollView>
    </SafeAreaView>
  );
}

function SourceButton({ source, label, busy, choose }: {
  source: Source; label: string; busy: boolean; choose: (source: Source) => Promise<void>;
}) {
  return (
    <Pressable accessibilityRole="button" disabled={busy} onPress={() => void choose(source)}
      style={({ pressed }) => [s.source, pressed && ui.pressed, busy && s.dim]}>
      <Ionicons name={source === 'gallery' ? 'images-outline' : source === 'camera' ? 'camera-outline' : 'scan'}
        size={21} color={color.pine} />
      <Text style={ui.link}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.forest },
  header: { ...ui.row, paddingHorizontal: 10, paddingTop: 5 },
  close: { alignItems: 'center', justifyContent: 'center', width: 48, height: 48 },
  title: { ...ui.label, flexShrink: 1, flexGrow: 1, color: 'white', textAlign: 'center' },
  loadingText: { ...ui.label, color: 'white', textAlign: 'center' },
  hint: { ...ui.body, color: 'white', textAlign: 'center' },
  content: { flexGrow: 1 },
  frame: { flexGrow: 1, backgroundImage: 'radial-gradient(ellipse at center, #155846, #093D32)', alignItems: 'center', paddingTop: 16, paddingBottom: 30 },
  image: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  corner: { position: 'absolute', width: 24, height: 24, borderLeftWidth: 3, borderTopWidth: 3,
    borderTopLeftRadius: 6, borderColor: color.lime },
  loading: { ...StyleSheet.absoluteFill, backgroundColor: '#093D32E8', justifyContent: 'center', gap: 14, padding: 20 },
  sheet: { backgroundColor: color.paper, borderTopLeftRadius: 30, borderTopRightRadius: 30 },
  controls: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 21, paddingTop: 23, paddingBottom: 18, gap: 9 },
  destination: { ...ui.row, paddingVertical: 5, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: color.line },
  primary: { marginTop: 7 },
  sources: { flexDirection: 'row', justifyContent: 'space-around', gap: 8, flexWrap: 'wrap' },
  source: { alignItems: 'center', justifyContent: 'center', gap: 5, minHeight: 60 },
  link: { minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  note: { color: color.muted, fontSize: 13, textAlign: 'center' },
  error: { ...ui.body, color: '#9E3227' },
  dim: { opacity: 0.5 },
});
