import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Artwork, color, face, ui } from '../design';
import type { Tab } from './dashboard';

const tabs = [
  { id: 'home', label: 'Home', icon: 'home-outline', selected: 'home' },
  { id: 'insights', label: 'Insights', icon: 'stats-chart-outline', selected: 'stats-chart' },
  { id: 'scan', label: 'Scan', icon: 'scan-outline', selected: 'scan' },
  { id: 'history', label: 'Receipts', icon: 'receipt-outline', selected: 'receipt' },
  { id: 'members', label: 'Members', icon: 'people-outline', selected: 'people' },
] as const;

export function HouseholdHeader({ name, nickname, onPress, disabled }: {
  name: string; nickname: string; onPress: () => void; disabled: boolean;
}) {
  return (
    <View style={s.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={'Switch household, ' + name}
        disabled={disabled} onPress={onPress} style={s.switch}>
        <Artwork name="house" size={57} />
        <Text numberOfLines={1} style={s.name}>{name}</Text>
        <Ionicons name="chevron-down" size={17} color={color.ink} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Account and households"
        onPress={onPress} disabled={disabled} style={s.profile}>
        <View style={s.avatar}>
          <Text style={s.initial} numberOfLines={1}>{Array.from(nickname.trim())[0]?.toUpperCase()}</Text>
        </View>
      </Pressable>
    </View>
  );
}

export function TabBar({ current, onChange, disabled }: {
  current: Tab; onChange: (next: Tab) => void; disabled: boolean;
}) {
  return (
    <SafeAreaView edges={['bottom']} style={s.bottom}>
      <View accessibilityRole="tablist" style={s.bar}>
        {tabs.map(tab => {
          const selected = current === tab.id;
          const scan = tab.id === 'scan';
          return (
            <Pressable key={tab.id} accessibilityRole="tab" accessibilityLabel={tab.label}
              accessibilityState={{ selected, disabled }} disabled={disabled}
              onPress={() => onChange(tab.id)} style={({ pressed }) => [s.tab, pressed && s.pressed]}>
              <View style={[s.icon, scan && s.scan]}>
                <Ionicons name={selected ? tab.selected : tab.icon} size={scan ? 29 : 24} color={scan ? color.ink : selected ? color.pine : color.muted} />
              </View>
              <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit style={[s.label, (selected || scan) && s.active]}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  header: { ...ui.row, justifyContent: 'space-between', width: '100%', maxWidth: 560,
    alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 4 },
  switch: { ...ui.row, flexShrink: 1, gap: 7 },
  name: { fontFamily: face.heavy, color: color.ink, fontSize: 24, letterSpacing: -0.9, flexShrink: 1 },
  profile: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  avatar: { backgroundColor: color.lilac, borderRadius: 20, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  initial: ui.label,
  bottom: { backgroundColor: color.paper, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#CACBC6' },
  bar: { flexDirection: 'row', maxWidth: 600, width: '100%', alignSelf: 'center' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', paddingTop: 5, paddingBottom: 7, gap: 4 },
  icon: { height: 38, justifyContent: 'center', alignItems: 'center' },
  scan: { width: 54, height: 54, borderRadius: 27, backgroundColor: color.lime, marginTop: -16 },
  label: { fontSize: 12, fontFamily: face.medium, color: color.muted, textAlign: 'center' },
  active: { color: color.pine, fontFamily: face.heavy },
  pressed: ui.pressed,
});
