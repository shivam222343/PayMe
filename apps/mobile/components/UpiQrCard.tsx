import QRCode from 'qrcode';
import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { theme } from '../constants/theme';

interface UpiQrCardProps {
  value: string;
  size?: number;
}

export interface UpiQrCardHandle {
  toPngBase64: () => Promise<string | null>;
}

export const UpiQrCard = forwardRef<UpiQrCardHandle, UpiQrCardProps>(function UpiQrCard(
  { value, size = 220 },
  ref,
) {
  const svgRef = useRef<Svg>(null);

  const { pathData, moduleCount } = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const data = qr.modules.data;
    const commands: string[] = [];

    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (data[row * count + col]) {
          commands.push(`M${col},${row}h1v1h-1z`);
        }
      }
    }

    return {
      pathData: commands.join(''),
      moduleCount: count,
    };
  }, [value]);

  useImperativeHandle(
    ref,
    () => ({
      toPngBase64: () =>
        new Promise<string | null>((resolve) => {
          const instance = svgRef.current;
          if (!instance || typeof instance.toDataURL !== 'function') {
            resolve(null);
            return;
          }
          try {
            instance.toDataURL(
              (rawBase64) => {
                if (!rawBase64) {
                  resolve(null);
                  return;
                }
                const cleaned = rawBase64.replace(/^data:image\/\w+;base64,/, '');
                resolve(cleaned || null);
              },
              { width: 640, height: 640 },
            );
          } catch {
            resolve(null);
          }
        }),
    }),
    [],
  );

  const quietZone = 2;
  const viewBoxSize = moduleCount + quietZone * 2;

  return (
    <View style={styles.wrapper}>
      <Svg
        ref={svgRef}
        width={size}
        height={size}
        viewBox={`-${quietZone} -${quietZone} ${viewBoxSize} ${viewBoxSize}`}
      >
        <Rect
          x={-quietZone}
          y={-quietZone}
          width={viewBoxSize}
          height={viewBoxSize}
          fill="#FFFFFF"
        />
        <Path d={pathData} fill={theme.colors.primary} />
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
