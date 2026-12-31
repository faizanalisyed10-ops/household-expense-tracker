import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Artwork, color, ui } from '../design';
import type { Member } from '../households/dashboard';
import type { Receipt } from './receiptStorage';
import { receiptList, type Filter } from './receiptList';

type Props = {
  rows: Receipt[];
  user: string;
  members: Member[];
  onOpen: (row: Receipt) => void;
  filter?: Filter;
  query?: string;
};

export function ReceiptRows({ rows, user, members, onOpen, filter, query }: Props) {
  const entries = receiptList(rows, user, members, filter ?? 'All', query ?? '', new Date());
  if (!entries.length) return <Text style={ui.body}>No matches. Try another name, date or filter.</Text>;

  return (
    <View>
      {entries.map(({ row, group, time, name }, index) => {
        const heading = filter && entries[index - 1]?.group !== group;
        return (
          <View key={row.id}>
            {!!heading && <Text accessibilityRole="header" style={s.section}>{group}</Text>}
            <Pressable accessibilityRole="button" onPress={() => onOpen(row)}
              style={({ pressed }) => [s.row, index > 0 && !heading && s.line, pressed && ui.pressed]}>
              <Artwork name="receipt" size={51} />
              <View style={ui.fill}>
                <Text style={ui.label} numberOfLines={1}>{filter ? name : group}</Text>
                <Text style={ui.body} numberOfLines={1}>{filter ? time : time + ' · ' + name}</Text>
              </View>
              <Ionicons name="chevron-forward" color={color.muted} size={18} />
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  section: { ...ui.heading, fontSize: 20, marginVertical: 7 },
  row: { ...ui.row, paddingVertical: 10, gap: 13 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: color.line },
});
