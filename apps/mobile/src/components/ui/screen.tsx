import { type PropsWithChildren } from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type ScreenProps = PropsWithChildren<{
  /** Scrollable content (default) or fixed layout. */
  scroll?: boolean;
  /** Extra bottom padding for tab screens. */
  withTabBar?: boolean;
  refreshControl?: ScrollViewProps['refreshControl'];
}>;

/**
 * Standard page container: themed background, safe area, centered column
 * capped at MaxContentWidth so web stays readable.
 */
export function Screen({
  children,
  scroll = true,
  withTabBar = false,
  refreshControl,
}: ScreenProps) {
  const theme = useTheme();
  const bottomPad = withTabBar ? BottomTabInset + Spacing.three : Spacing.three;

  if (!scroll) {
    return (
      <View style={[styles.fill, { backgroundColor: theme.background }]}>
        <SafeAreaView style={styles.fill}>
          <View style={[styles.column, { paddingBottom: bottomPad }]}>{children}</View>
        </SafeAreaView>
      </View>
    );
  }

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
        <ScrollView
          style={styles.fill}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPad }]}
          refreshControl={refreshControl}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.column}>{children}</View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    alignItems: 'center',
  },
  column: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.three,
    gap: Spacing.three,
  },
});
