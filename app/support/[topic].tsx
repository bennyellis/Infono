import { router, useLocalSearchParams } from 'expo-router';
import { FlaskConical } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { SubHeader } from '../../src/components/Header';
import { Button, Card } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { ARTICLES } from '../../src/features/support/content';
import { colors, space, type } from '../../src/theme/tokens';

export default function SupportArticle() {
  const { topic } = useLocalSearchParams<{ topic: string }>();
  const article = ARTICLES.find((a) => a.id === topic);
  if (!article) {
    return (
      <Screen header={<SubHeader title="Help" />}>
        <Text style={type.bodyMuted}>This help topic could not be found.</Text>
      </Screen>
    );
  }
  return (
    <Screen header={<SubHeader title={article.title} />}>
      <Text style={[type.bodyMuted, { marginBottom: space.lg }]}>{article.subtitle}</Text>
      <View style={{ gap: space.md }}>
        {article.blocks.map((b, i) => {
          switch (b.kind) {
            case 'h':
              return (
                <Text key={i} style={[type.headline, { marginTop: space.sm }]} accessibilityRole="header">
                  {b.text}
                </Text>
              );
            case 'p':
              return (
                <Text key={i} style={[type.body, styles.p]}>
                  {b.text}
                </Text>
              );
            case 'list':
              return (
                <View key={i} style={{ gap: 6 }}>
                  {b.items.map((it) => (
                    <View key={it} style={styles.li}>
                      <View style={styles.bullet} />
                      <Text style={[type.body, styles.p, { flex: 1 }]}>{it}</Text>
                    </View>
                  ))}
                </View>
              );
            case 'proposed':
              return (
                <Card key={i} style={styles.proposed}>
                  <FlaskConical size={18} color={colors.warning} />
                  <Text style={[type.caption, { flex: 1, color: colors.textSecondary, lineHeight: 18 }]}>
                    <Text style={{ color: colors.warning, fontWeight: '600' }}>Proposed · </Text>
                    {b.text}
                  </Text>
                </Card>
              );
            case 'link':
              return <Button key={i} variant="secondary" label={b.label} onPress={() => router.push(b.href as never)} />;
            default:
              return null;
          }
        })}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  p: { color: colors.textSecondary, lineHeight: 22 },
  li: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  bullet: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.accent, marginTop: 9 },
  proposed: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start', borderColor: 'rgba(255,176,32,0.3)' },
});
