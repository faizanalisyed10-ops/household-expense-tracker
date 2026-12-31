import Ionicons from '@expo/vector-icons/Ionicons';
import { color, ui } from './design';
import { useEffect } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';

export function BackHeader({ title, onBack }: { title: string; onBack: () => void }) {
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => listener.remove();
  }, [onBack]);

  return (
    <View style={s.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack}
        style={({ pressed }) => [s.touch, pressed && { opacity: 0.55 }]}>
        <View style={s.circle}>
          <Ionicons name="arrow-back" size={23} color={color.ink} />
        </View>
      </Pressable>
      <Text numberOfLines={1} style={s.title}>{title}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', width: '100%', maxWidth: 560,
    alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 6, gap: 10 },
  touch: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  circle: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.soft, justifyContent: 'center', alignItems: 'center' },
  title: { ...ui.label, flex: 1 },
});
