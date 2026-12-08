import { StyleSheet, Text, View } from 'react-native';
import Svg, { G, Rect, Text as SvgText } from 'react-native-svg';
import { theme } from '../constants/theme';

export interface ChartBarPoint {
  label: string;
  revenuePaise: number;
  expensePaise: number;
}

export function RevenueExpenseChart({ points }: { points: ChartBarPoint[] }) {
  if (points.length === 0) {
    return <Text style={styles.empty}>No chart data in this period.</Text>;
  }

  const maxVal = Math.max(
    100,
    ...points.flatMap((p) => [p.revenuePaise, p.expensePaise]),
  );

  const width = 320;
  const chartHeight = 130;
  const labelHeight = 22;
  const slotWidth = width / points.length;
  const barWidth = Math.min(14, Math.max(6, (slotWidth - 10) / 2));

  return (
    <View style={styles.wrap}>
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: theme.colors.primary }]} />
          <Text style={styles.legendText}>Collections</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: theme.colors.warning }]} />
          <Text style={styles.legendText}>Expenses</Text>
        </View>
      </View>

      <Svg width="100%" height={chartHeight + labelHeight} viewBox={`0 0 ${width} ${chartHeight + labelHeight}`}>
        {points.map((point, index) => {
          const revH = Math.max(2, Math.round((point.revenuePaise / maxVal) * (chartHeight - 10)));
          const expH = Math.max(2, Math.round((point.expensePaise / maxVal) * (chartHeight - 10)));
          const groupX = index * slotWidth + slotWidth / 2;

          return (
            <G key={point.label}>
              <Rect
                x={groupX - barWidth - 1.5}
                y={chartHeight - revH}
                width={barWidth}
                height={revH}
                rx={3}
                fill={theme.colors.primary}
              />
              <Rect
                x={groupX + 1.5}
                y={chartHeight - expH}
                width={barWidth}
                height={expH}
                rx={3}
                fill={theme.colors.warning}
              />
              <SvgText
                x={groupX}
                y={chartHeight + 14}
                fontSize={9}
                fill={theme.colors.textSecondary}
                textAnchor="middle"
              >
                {point.label}
              </SvgText>
            </G>
          );
        })}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  legendRow: { flexDirection: 'row', gap: 16 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legendText: { fontSize: 12, color: theme.colors.textSecondary, fontWeight: '600' },
  empty: { fontSize: 13, color: theme.colors.textSecondary },
});
