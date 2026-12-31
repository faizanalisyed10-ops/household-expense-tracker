import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated as Motion, AppState, Easing, useWindowDimensions, Keyboard, KeyboardAvoidingView, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, ReduceMotion, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Artwork, color, face, ui } from '../design';
import { HouseholdScreen } from '../households/HouseholdScreen';
import { ReceiptCaptureScreen } from '../receipts/ReceiptCaptureScreen';
import { client, config } from './client';
import { confirmation, submit } from './account';

type Account = { id: string; email?: string; recover: boolean };

export function AccountScreen() {
  const [account, setAccount] = useState<Account | null>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const reducedMotion = useReducedMotion();
  const [finished, setFinished] = useState(false);
  const finishLaunch = useCallback(() => setFinished(true), []);
  const [opening, setOpening] = useState(!reducedMotion);
  const [repeated, setRepeated] = useState('');
  const [repeatVisible, setRepeatVisible] = useState(false);
  const repeatInput = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (reducedMotion) return;
    const timer = setTimeout(() => setOpening(false), 880);
    return () => clearTimeout(timer);
  }, [reducedMotion]);

  const [visible, setVisible] = useState(false);
  const [typing, setTyping] = useState(Keyboard.isVisible());
  const [focus, setFocus] = useState<'email' | 'password' | 'repeat' | null>(null);
  const passwordInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const fields = useRef(0);
  const offsets = useRef({ email: 0, password: 0, repeat: 0 });

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setTyping(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setTyping(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  const revealField = useCallback(() => {
    if (!typing || !focus) return;
    // Measure inside the resized scroll area, including the field label.
    scroll.current?.scrollTo({ y: Math.max(0, fields.current + offsets.current[focus] - 12), animated: false });
  }, [typing, focus]);

  useEffect(() => {
    if (typing && focus) {
      const frame = requestAnimationFrame(revealField);
      return () => cancelAnimationFrame(frame);
    }
    if (!typing) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [typing, focus, revealField]);

  useEffect(() => {
    const auth = client?.auth;
    if (!auth) return;
    const { data } = auth.onAuthStateChange((event, session) => {
      const user = session?.user;
      setAccount(old => !user ? null : old?.id === user.id ? old : {
        id: user.id, email: user.email, recover: event === 'INITIAL_SESSION',
      });
      if (user || event === 'SIGNED_OUT') {
        setEmail('');
        setPassword('');
        setRepeated('');
        setRepeatVisible(false);
        setRegister(false);
        setMessage('');
      }
    });
    function refresh(state: string) {
      if (state === 'active') void auth?.startAutoRefresh();
      else void auth?.stopAutoRefresh();
    }
    refresh(AppState.currentState ?? 'unknown');
    const listener = AppState.addEventListener('change', refresh);
    return () => {
      listener.remove();
      data.subscription.unsubscribe();
      void auth.stopAutoRefresh();
    };
  }, []);

  const waiting = !!client && account === undefined;
  function withLaunch(screen: React.ReactNode) {
    return (
      <View style={s.page}>
        {screen}
        {!finished && (!reducedMotion || waiting) && (
          <Launch ready={!opening && !waiting} loading={!opening && waiting} onFinish={finishLaunch} />
        )}
      </View>
    );
  }

  if (opening || waiting) return withLaunch(null);

  if (!client) {
    const hint = config.kind === 'missing' ? 'Local preview · Accounts not configured'
      : 'Local preview · Check your Supabase URL and publishable key';
    return withLaunch(<Animated.View entering={appear} style={s.page}>
      <ReceiptCaptureScreen account={<Text style={s.text}>{hint}</Text>} />
    </Animated.View>);
  }


  async function run() {
    if (!client || busy) return;
    Keyboard.dismiss();
    setVisible(false);
    setRepeatVisible(false);
    setBusy(true);
    setMessage('');
    const result = await submit(client.auth, account ? 'logout' : register ? 'register' : 'login', email, password, repeated);
    setMessage(result);
    if (result === confirmation) {
      setRegister(false);
      setPassword('');
      setRepeated('');
      setRepeatVisible(false);
    }
    setBusy(false);
  }

  const feedback = message ? <Text accessibilityLiveRegion="polite" style={s.text}>{message}</Text> : null;
  if (account) {
    return withLaunch(<Animated.View key={account.id} entering={appear} style={s.page}>
      <HouseholdScreen db={client} user={account.id} recover={account.recover} account={
      <View>
        <View style={s.row}>
          <Text style={[s.text, { flex: 1 }]} numberOfLines={1}>{account.email}</Text>
          <Pressable accessibilityRole="button" disabled={busy} onPress={run}>
            <Text style={s.link}>{busy ? 'Signing out…' : 'Sign out'}</Text>
          </Pressable>
        </View>
        {feedback}
      </View>
      } />
    </Animated.View>);
  }

  const confirmed = message === confirmation;
  const title = register ? 'Create account' : 'Sign in';
  return withLaunch(
    <KeyboardAvoidingView behavior="padding" style={s.page}>
      <SafeAreaView style={s.page} edges={typing ? ['top', 'left', 'right'] : undefined}>
        <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          onLayout={revealField} onContentSizeChange={revealField}
          contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
          {!typing && (
            <Animated.View entering={appear} style={s.intro}>
              <View style={s.brand}>
                <Artwork name="house" size={52} />
                <Text style={s.brandName}>Household Expenses</Text>
              </View>
              <Animated.View key={confirmed ? 'confirmed' : title} entering={appear}>
                <Text accessibilityRole="header" style={s.heading}>
                  {confirmed ? 'Check your inbox' : register ? 'Create your account' : 'Welcome back'}
                </Text>
                <Text style={s.subtitle} accessibilityLiveRegion="polite">
                  {confirmed ? 'Check ' + email.trim() + ' for a confirmation link, then sign in here.'
                    : register ? 'We’ll email you a link to confirm your address.'
                      : 'Sign in to scan your next receipt.'}
                </Text>
              </Animated.View>
            </Animated.View>
          )}
          <View onLayout={e => { fields.current = e.nativeEvent.layout.y; }} style={s.form}>
            <View onLayout={e => { offsets.current.email = e.nativeEvent.layout.y; }}>
              <Text style={s.caption}>Email address</Text>
              <View style={[s.field, focus === 'email' && s.focused]}>
                <TextInput style={s.input} accessibilityLabel="Email address" autoCapitalize="none"
                  autoCorrect={false} keyboardType="email-address" autoComplete="email"
                  placeholder="you@example.com" placeholderTextColor="#697972" selectionColor={green}
                  returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => passwordInput.current?.focus()}
                  onFocus={() => setFocus('email')} onBlur={() => setFocus(null)}
                  value={email} onChangeText={value => { setEmail(value); setMessage(''); }} editable={!busy} />
              </View>
            </View>
            <View onLayout={e => { offsets.current.password = e.nativeEvent.layout.y; }}>
              <Text style={s.caption}>Password</Text>
              <View style={[s.field, focus === 'password' && s.focused]}>
                <TextInput ref={passwordInput} style={s.input} accessibilityLabel="Password"
                  secureTextEntry={!visible} autoCapitalize="none" autoCorrect={false} selectionColor={green}
                  autoComplete={register ? 'new-password' : 'current-password'} value={password}
                  returnKeyType={register ? "next" : "done"} submitBehavior={register ? "submit" : "blurAndSubmit"}
                  onFocus={() => setFocus('password')} onBlur={() => setFocus(null)}
                  onChangeText={value => { setPassword(value); setMessage(''); }} editable={!busy}
                  onSubmitEditing={register ? () => repeatInput.current?.focus() : run} />
                <Pressable accessibilityRole="button" accessibilityLabel={visible ? 'Hide password' : 'Show password'}
                  disabled={busy} onPress={() => setVisible(!visible)} style={s.toggle}>
                  <Text style={s.action}>{visible ? 'Hide' : 'Show'}</Text>
                </Pressable>
              </View>
              {register && <Text style={s.hint}>At least 8 characters</Text>}
            </View>
            {register && (
              <Animated.View entering={appear} onLayout={e => { offsets.current.repeat = e.nativeEvent.layout.y; }}>
                <Text style={s.caption}>Confirm password</Text>
                <View style={[s.field, focus === 'repeat' && s.focused]}>
                  <TextInput ref={repeatInput} style={s.input} accessibilityLabel="Confirm password"
                    secureTextEntry={!repeatVisible} autoCapitalize="none" autoCorrect={false}
                    autoComplete="new-password" selectionColor={green} returnKeyType="done"
                    onFocus={() => setFocus('repeat')} onBlur={() => setFocus(null)}
                    value={repeated} onChangeText={value => { setRepeated(value); setMessage(''); }}
                    editable={!busy} onSubmitEditing={run} />
                  <Pressable accessibilityRole="button" style={s.toggle} disabled={busy}
                    accessibilityLabel={repeatVisible ? 'Hide confirmation' : 'Show confirmation'}
                    onPress={() => setRepeatVisible(!repeatVisible)}>
                    <Text style={s.action}>{repeatVisible ? 'Hide' : 'Show'}</Text>
                  </Pressable>
                </View>
                {password.length >= 8 && repeated === password &&
                  <Animated.Text entering={appear} style={s.match}>Passwords match</Animated.Text>}
              </Animated.View>
            )}
            {!!message && !confirmed && (
              <Animated.Text entering={appear} accessibilityLiveRegion="polite" style={s.error}>{message}</Animated.Text>
            )}
            <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{ busy }}
              style={({ pressed }) => [s.button, pressed && s.pressed]} onPress={run}>
              {busy && <ActivityIndicator color={color.pine} />}
              <Text style={s.label}>{busy ? 'Please wait…' : title}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy} style={s.switch} onPress={() => {
              Keyboard.dismiss();
              setVisible(false);
              setMessage('');
              setPassword('');
              setRepeated('');
              setRepeatVisible(false);
              setRegister(!register);
            }}>
              <Text style={s.prompt}>{register ? 'Already registered?  ' : 'New here?  '}
                <Text style={s.action}>{register ? 'Sign in' : 'Create an account'}</Text>
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

// Drive all six strips from one native clock. The destination is mounted
// underneath before the wipe starts. Remove the overlay only after completion.
const stripCount = 6;

function Launch({ ready, loading, onFinish }: {
  ready: boolean;
  loading: boolean;
  onFinish: () => void;
}) {
  const { height } = useWindowDimensions();
  const [progress] = useState(() => new Motion.Value(0));

  useEffect(() => {
    if (!ready) return;
    const wipe = Motion.timing(progress, {
      toValue: 1,
      duration: 950,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    wipe.start(({ finished }) => { if (finished) onFinish(); });
    return () => wipe.stop();
  }, [ready, progress, onFinish]);

  return (
    <View style={s.overlay} collapsable={false}>
      <StatusBar barStyle={ready ? 'dark-content' : 'light-content'} />
      {Array.from({ length: stripCount }, (_, index) => {
        const start = index * 0.06;
        const translateY = progress.interpolate({
          inputRange: [start, start + 0.14, start + 0.35, start + 0.56, start + 0.7],
          outputRange: [0, height * 0.08, height * 0.5, height * 0.92, height + 4],
          extrapolate: 'clamp',
        });
        return (
          <Motion.View key={index} style={[s.strip, {
            left: `${index * 100 / stripCount}%`,
            right: `${(stripCount - index - 1) * 100 / stripCount}%`,
            transform: [{ translateY }],
          }]} />
        );
      })}
      <Motion.View style={[s.launch, {
        opacity: progress.interpolate({ inputRange: [0, 0.32], outputRange: [1, 0], extrapolate: 'clamp' }),
        transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 150] }) }],
      }]}>
        <Animated.View entering={rise} style={s.art}><Artwork name="receipt" size={144} /></Animated.View>
        <Animated.Text entering={wordmark} style={s.wordmark}>Household Expenses</Animated.Text>
        {loading && <ActivityIndicator style={s.loader} color="#ADFFD1" accessibilityLabel="Restoring session" />}
      </Motion.View>
    </View>
  );
}

const wordmark = FadeInDown.delay(110).duration(350).reduceMotion(ReduceMotion.System);
const appear = FadeIn.duration(180).reduceMotion(ReduceMotion.System);
const rise = FadeInDown.duration(320).reduceMotion(ReduceMotion.System);
const ink = color.ink;
const green = color.pine;

const s = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, zIndex: 10, overflow: 'hidden' },
  strip: { position: 'absolute', top: 0, bottom: 0, marginHorizontal: -1, zIndex: 1, backgroundColor: color.forest },
  launch: { ...StyleSheet.absoluteFill, zIndex: 2, justifyContent: 'center', alignItems: 'center', padding: 24 },
  wordmark: { color: color.paper, fontSize: 30, letterSpacing: -1, fontFamily: face.heavy, textAlign: 'center' },
  loader: { position: 'absolute', bottom: '15%' },
  match: { marginTop: 6, fontSize: 14, color: green, fontWeight: '600' },
  page: { flex: 1, backgroundColor: color.paper },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 16,
    width: '100%', maxWidth: 480, alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  text: { color: '#405953', fontSize: 16, lineHeight: 23 },
  link: { color: green, textAlign: 'center', fontWeight: '700', fontSize: 16, paddingVertical: 14 },
  intro: { marginBottom: 26 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 38 },
  brandName: { ...ui.label, flexShrink: 1 },
  art: { alignSelf: 'center', marginBottom: 16 },
  heading: ui.title,
  subtitle: { marginTop: 8, fontSize: 16, lineHeight: 23, color: '#49645B' },
  form: { gap: 18 },
  caption: { color: ink, fontWeight: '700', fontSize: 15, marginBottom: 8 },
  field: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, borderWidth: 1,
    padding: 1, borderColor: '#81948B', backgroundColor: '#FFF' },
  focused: { borderColor: green, borderWidth: 2, padding: 0 },
  input: { flex: 1, minHeight: 52, paddingHorizontal: 15, color: ink, fontSize: 17 },
  toggle: { minHeight: 48, paddingHorizontal: 16, justifyContent: 'center' },
  hint: { color: '#49645B', marginTop: 6, fontSize: 14 },
  error: { color: '#9E3227', fontSize: 15, lineHeight: 21 },
  button: { ...ui.action, marginTop: 4 },
  pressed: ui.pressed,
  label: ui.label,
  switch: { minHeight: 48, justifyContent: 'center', marginTop: -8 },
  prompt: { color: '#49645B', fontSize: 16, textAlign: 'center' },
  action: { color: green, fontSize: 16, fontWeight: '700' },
});
