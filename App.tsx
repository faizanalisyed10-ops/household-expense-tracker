import { Manrope_600SemiBold } from '@expo-google-fonts/manrope/600SemiBold';
import { Manrope_800ExtraBold } from '@expo-google-fonts/manrope/800ExtraBold';
import { useFonts } from 'expo-font';
import { StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AccountScreen } from './src/features/auth/AccountScreen';

export default function App() {
  const [ready, error] = useFonts({ Manrope_600SemiBold, Manrope_800ExtraBold });
  if (!ready && !error) return null;
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <AccountScreen />
    </SafeAreaProvider>
  );
}
