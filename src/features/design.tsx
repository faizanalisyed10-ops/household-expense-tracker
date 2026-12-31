import { Image, Platform, StyleSheet, Vibration, View } from 'react-native';

export const color = {
  paper: '#F8F7F4', ink: '#191A1A', pine: '#104737', forest: '#093D32',
  lime: '#C4F76A', lilac: '#E6DDF9', muted: '#606362', line: '#DEDEDA', soft: '#EDECE8',
};

export const face = { heavy: 'Manrope_800ExtraBold', medium: 'Manrope_600SemiBold' };

export const ui = StyleSheet.create({
  title: { fontFamily: face.heavy, color: color.ink, fontSize: 35, letterSpacing: -1.4 },
  heading: { fontFamily: face.heavy, color: color.ink, fontSize: 23, letterSpacing: -0.8 },
  label: { fontFamily: face.heavy, color: color.ink, fontSize: 17, letterSpacing: -0.35 },
  body: { fontSize: 15, lineHeight: 22, color: color.muted },
  link: { fontFamily: face.heavy, fontSize: 15, color: color.pine },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fill: { flex: 1 },
  action: { backgroundColor: color.lime, borderRadius: 17, padding: 15, minHeight: 56,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  pressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
});

export function uploadFeedback() {
  // Android supports a short pulse. Other platforms can ignore duration.
  if (Platform.OS === 'android') Vibration.vibrate(18);
}

// Each illustration occupies one quadrant of the bundled transparent sheet.
const tiles = { house: [0, 0], folder: [1, 0], receipt: [0, 1], camera: [1, 1] };
export function Artwork({ name, size }: { name: keyof typeof tiles; size: number }) {
  const [x, y] = tiles[name];
  return (
    <View importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, overflow: 'hidden' }}>
      <Image accessible={false} source={require('../../assets/household.png')} resizeMode="contain"
        style={{ position: 'absolute', left: -x * size, top: -y * size, width: size * 2, height: size * 2 }} />
    </View>
  );
}
