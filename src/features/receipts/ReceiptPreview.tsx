import Ionicons from '@expo/vector-icons/Ionicons';
import { color, ui } from '../design';
import { useState } from 'react';
import { Image, Modal, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import {
  GestureDetector, GestureHandlerRootView, GestureStateManager, useManualGesture,
} from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { fit, trackPhoto, zoomPhoto, type Anchor, type Size } from './previewZoom';

type Props = { uri: string; onError: () => void };

export function ReceiptPreview({ uri, onError }: Props) {
  const [image, setImage] = useState<Size>();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <>
      <Pressable
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel="Open receipt full screen"
        disabled={!image}
        onPress={() => setOpen(true)}
      >
        <Image
          source={{ uri }}
          resizeMode="contain"
          style={StyleSheet.absoluteFill}
          onLoad={({ nativeEvent: { source } }) => {
            if (source.width > 0 && source.height > 0) {
              setImage({ width: source.width, height: source.height });
            } else onError();
          }}
          onError={onError}
        />
        <View style={[styles.iconCircle, styles.expand]} pointerEvents="none">
          <Ionicons name="expand-outline" size={21} color="white" />
        </View>
      </Pressable>
      {open && image && (
        <Modal animationType="fade" hardwareAccelerated onRequestClose={close}>
          <GestureHandlerRootView style={styles.viewer}>
            <SafeAreaProvider>
              <SafeAreaView style={styles.viewer}>
                <StatusBar barStyle="light-content" />
                <View style={styles.header}>
                  <Text style={styles.title}>Receipt</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Close receipt"
                    onPress={close} style={styles.closeTarget}>
                    {({ pressed }) => (
                      <View style={[styles.iconCircle, pressed && styles.pressed]} pointerEvents="none">
                        <Ionicons name="close" size={24} color="white" />
                      </View>
                    )}
                  </Pressable>
                </View>
                <ZoomablePhoto uri={uri} image={image} onError={onError} />
              </SafeAreaView>
            </SafeAreaProvider>
          </GestureHandlerRootView>
        </Modal>
      )}
    </>
  );
}

function ZoomablePhoto({ uri, image, onError }: Props & { image: Size }) {
  const frame = useSharedValue<Size>({ width: 0, height: 0 });
  const zoom = useSharedValue(fit);
  const anchor = useSharedValue<Anchor | null>(null);

  // The detector stays fixed. Only the photo underneath it moves.
  const gesture = useManualGesture({
    onTouchesDown: event => {
      'worklet';
      if (event.numberOfTouches === 1) GestureStateManager.activate(event.handlerTag);
      anchor.set(trackPhoto(event.allTouches, null, zoom.get(), frame.get(), image).anchor);
    },
    onTouchesMove: event => {
      'worklet';
      const next = trackPhoto(event.allTouches, anchor.get(), zoom.get(), frame.get(), image);
      anchor.set(next.anchor);
      zoom.set(next.zoom);
    },
    onTouchesUp: event => {
      'worklet';
      // Android may include the lifted finger in allTouches for this event.
      const left = event.allTouches.filter(t => !event.changedTouches.some(up => up.id === t.id));
      anchor.set(trackPhoto(left, null, zoom.get(), frame.get(), image).anchor);
      if (!left.length) GestureStateManager.deactivate(event.handlerTag);
    },
    onTouchesCancel: () => {
      'worklet';
      anchor.set(null);
    },
  });

  const transform = useAnimatedStyle(() => {
    const { x, y, scale } = zoom.get();
    return { transform: [{ translateX: x }, { translateY: y }, { scale }] };
  });

  function adjust(factor: number) {
    anchor.set(null);
    zoom.set(current => zoomPhoto(current, current.scale * factor, frame.get(), image));
  }

  return (
    <>
      <GestureDetector gesture={gesture}>
        <View collapsable={false} style={styles.viewport} onLayout={({ nativeEvent: { layout } }) => {
          frame.set({ width: layout.width, height: layout.height });
          anchor.set(null);
          zoom.set(fit);
        }}>
          <Animated.Image
            pointerEvents="none"
            source={{ uri }}
            accessibilityLabel="Selected receipt. Pinch to zoom and drag to pan."
            resizeMode="contain"
            resizeMethod="resize"
            resizeMultiplier={2}
            onError={onError}
            style={[StyleSheet.absoluteFill, transform]}
          />
        </View>
      </GestureDetector>
      <View style={styles.controls}>
        <Pressable accessibilityRole="button" accessibilityLabel="Zoom out"
          onPress={() => adjust(1 / 1.5)} style={styles.button}>
          <Text style={styles.symbol}>−</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Fit whole receipt"
          onPress={() => adjust(0)} style={styles.button}>
          <Text style={styles.fit}>Fit</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Zoom in"
          onPress={() => adjust(1.5)} style={styles.button}>
          <Text style={styles.symbol}>+</Text>
        </Pressable>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  iconCircle: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#203531',
    alignItems: 'center', justifyContent: 'center' },
  expand: { position: 'absolute', right: 12, top: 12, backgroundColor: '#102622D9' },
  closeTarget: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: '#38574F' },
  viewer: { flex: 1, backgroundColor: '#071E18' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingLeft: 20, paddingRight: 10, paddingVertical: 4 },
  title: { ...ui.label, color: color.paper },
  viewport: { flex: 1, overflow: 'hidden' },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, paddingVertical: 8 },
  button: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#203531', borderRadius: 24, paddingHorizontal: 12 },
  symbol: { color: 'white', fontSize: 26, fontWeight: '500' },
  fit: { fontSize: 16, fontWeight: '600', color: 'white' },
});
