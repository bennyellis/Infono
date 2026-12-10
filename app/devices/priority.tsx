import { ArrowDown, ArrowUp } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { SubHeader } from '../../src/components/Header';
import { SourceIcon } from '../../src/components/icons';
import { Card, Divider, IconButton, Note } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { useApp } from '../../src/state';
import { colors, space, type } from '../../src/theme/tokens';

export default function PriorityScreen() {
  const device = useApp((s) => s.device);
  const setPriority = useApp((s) => s.setSourcePriority);
  const connected = device?.connection === 'connected';
  const sources = device?.sources ?? [];

  const move = (i: number, dir: -1 | 1) => {
    const ids = sources.map((s) => s.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setPriority(ids);
  };

  return (
    <Screen header={<SubHeader title="Connection Priority" />}>
      <Text style={[type.bodyMuted, { marginBottom: space.lg }]}>
        When more devices want audio than multipoint allows, the headphones keep the highest-priority devices. The first device is also
        preferred when the headphones power on.
      </Text>
      <Card padded={false} style={[{ paddingHorizontal: space.md }, !connected && { opacity: 0.5 }]}>
        {sources.map((s, i) => (
          <Animated.View key={s.id} layout={LinearTransition.duration(200)}>
            {i > 0 ? <Divider inset={60} /> : null}
            <View style={styles.row}>
              <Text style={[type.headline, styles.rank]}>{i + 1}</Text>
              <SourceIcon kind={s.kind} size={24} />
              <View style={{ flex: 1 }}>
                <Text style={type.body} numberOfLines={1}>
                  {s.name}
                </Text>
                <Text style={type.caption}>{s.connected ? 'Connected' : 'Not connected'}</Text>
              </View>
              <IconButton
                size={38}
                label={`Raise ${s.name} priority`}
                disabled={!connected || i === 0}
                onPress={() => move(i, -1)}
                icon={<ArrowUp size={18} color={colors.text} />}
              />
              <IconButton
                size={38}
                label={`Lower ${s.name} priority`}
                disabled={!connected || i === sources.length - 1}
                onPress={() => move(i, 1)}
                icon={<ArrowDown size={18} color={colors.text} />}
              />
            </View>
          </Animated.View>
        ))}
      </Card>
      {!connected ? (
        <View style={{ marginTop: space.md }}>
          <Note tone="warning">Connect your headphones to change priority.</Note>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64 },
  rank: { width: 20, textAlign: 'center', color: colors.accent },
});
