import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import QRCode from 'qrcode';
import { Linking, Platform, Share } from 'react-native';

export interface QrShareDetails {
  businessName: string;
  amountFormatted: string;
  upiId?: string | null;
  orderReference: string;
  expiresAt: string;
  secondsLeft: number;
  upiUri: string;
}

export function formatRemainingDuration(secondsLeft: number): string {
  const clamped = Math.max(0, Math.floor(secondsLeft));
  if (clamped <= 0) return 'Expired';
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  if (mins > 0) {
    return `${mins}m ${secs.toString().padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

export function formatExpiryClockTime(expiresAt: string): string {
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return 'soon';
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function buildQrShareMessage(details: QrShareDetails): string {
  const expiryClock = formatExpiryClockTime(details.expiresAt);
  const remaining = formatRemainingDuration(details.secondsLeft);

  const lines = [
    `PayMe Payment Request`,
    `Shop: ${details.businessName}`,
    `Amount: ${details.amountFormatted}`,
  ];

  if (details.upiId) {
    lines.push(`UPI ID: ${details.upiId}`);
  }

  lines.push(`Ref: ${details.orderReference}`);
  lines.push(
    details.secondsLeft > 0
      ? `Expires at: ${expiryClock} (valid for ${remaining})`
      : `Status: Expired (${expiryClock})`,
  );
  lines.push('');
  lines.push(`Scan the shared QR code or pay via UPI:`);
  lines.push(details.upiUri);

  return lines.join('\n');
}

async function createWebBrandedQrBlob(details: QrShareDetails): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  const width = 640;
  const height = 820;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Card background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Top brand strip (#123C2E) + logo orange stripe (#F97316)
  ctx.fillStyle = '#123C2E';
  ctx.fillRect(0, 0, width, 118);
  ctx.fillStyle = '#F97316';
  ctx.fillRect(0, 112, width, 6);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PayMe', width / 2, 48);

  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = '600 20px sans-serif';
  ctx.fillText(details.businessName, width / 2, 86);

  // Amount
  ctx.fillStyle = '#123C2E';
  ctx.font = '800 54px sans-serif';
  ctx.fillText(details.amountFormatted, width / 2, 192);

  // QR bitmap
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, details.upiUri, {
    width: 390,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#123C2E', light: '#FFFFFF' },
  });
  ctx.drawImage(qrCanvas, (width - 390) / 2, 224, 390, 390);

  // Expiration banner in logo orange tint
  const expiryClock = formatExpiryClockTime(details.expiresAt);
  const remaining = formatRemainingDuration(details.secondsLeft);
  const expiryLine =
    details.secondsLeft > 0
      ? `Expires at ${expiryClock} (valid for ${remaining})`
      : `QR Expired at ${expiryClock}`;

  ctx.fillStyle = '#FFF3E8';
  ctx.fillRect(48, 642, width - 96, 56);
  ctx.strokeStyle = '#FDBA74';
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 642, width - 96, 56);
  ctx.fillStyle = '#EA580C';
  ctx.font = 'bold 21px sans-serif';
  ctx.fillText(expiryLine, width / 2, 677);

  // Footer details
  ctx.fillStyle = '#4B5563';
  ctx.font = '500 18px sans-serif';
  ctx.fillText(
    details.upiId ? `UPI: ${details.upiId}  •  Ref: ${details.orderReference}` : `Ref: ${details.orderReference}`,
    width / 2,
    746,
  );
  ctx.fillStyle = '#6B7280';
  ctx.font = '500 16px sans-serif';
  ctx.fillText('Scan with GPay, PhonePe, Paytm, or any UPI app', width / 2, 782);

  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

function triggerWebPngDownload(blob: Blob, filename: string): boolean {
  if (typeof document === 'undefined') return false;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  return true;
}

export async function shareQrWithImageAndExpiry(
  details: QrShareDetails,
  getNativeSvgPngBase64: () => Promise<string | null>,
): Promise<string> {
  const message = buildQrShareMessage(details);
  const safeRef = details.orderReference.replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `payme-qr-${safeRef}.png`;

  if (Platform.OS === 'web') {
    const blob = await createWebBrandedQrBlob(details);
    await Clipboard.setStringAsync(message).catch(() => false);

    if (blob && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const FileCtor = globalThis.File;
      if (typeof FileCtor === 'function') {
        const imageFile = new FileCtor([blob], filename, { type: 'image/png' });
        const canShareFiles =
          typeof navigator.canShare === 'function' && navigator.canShare({ files: [imageFile] });
        if (canShareFiles) {
          try {
            await navigator.share({
              title: `PayMe ${details.amountFormatted} QR`,
              text: message,
              files: [imageFile],
            });
            return 'Shared QR card PNG image and expiration message.';
          } catch (err) {
            if (err instanceof Error && err.name === 'AbortError') {
              return 'Share cancelled.';
            }
          }
        }
      }
    }

    // Fallback when desktop browser does not support Web Share with image files:
    // Save the branded QR PNG directly and copy the expiration message so both are ready.
    if (blob && triggerWebPngDownload(blob, filename)) {
      return 'QR image downloaded & message copied! Attach the saved PNG + pasted message to share.';
    }

    return 'Payment message copied to clipboard.';
  }

  // Native (Android / iOS):
  const base64 = await getNativeSvgPngBase64();
  if (base64) {
    const cacheFile = new File(Paths.cache, filename);
    cacheFile.create({ intermediates: true, overwrite: true });
    cacheFile.write(base64, { encoding: 'base64' });
    await Clipboard.setStringAsync(message).catch(() => false);

    if (Platform.OS === 'ios') {
      await Share.share({
        title: `PayMe ${details.amountFormatted}`,
        message,
        url: cacheFile.uri,
      });
      return 'Shared QR image with expiration message.';
    }

    const canShareFile = await Sharing.isAvailableAsync();
    if (canShareFile) {
      await Sharing.shareAsync(cacheFile.uri, {
        mimeType: 'image/png',
        dialogTitle: `Share PayMe QR (${details.amountFormatted})`,
      });
      return 'QR image (with expiry inside card) shared. Message + UPI link also copied to clipboard.';
    }
  }

  await Share.share({
    title: `PayMe ${details.amountFormatted}`,
    message,
  });
  return 'Shared payment link and expiration details.';
}

export async function shareQrMessageOnly(details: QrShareDetails): Promise<string> {
  const message = buildQrShareMessage(details);

  if (Platform.OS === 'web') {
    await Clipboard.setStringAsync(message).catch(() => false);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `PayMe ${details.amountFormatted} Request`,
          text: message,
        });
        return 'Payment message with expiration time shared.';
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'Share cancelled.';
        }
        throw err;
      }
    }
    return 'Payment message with expiration time copied to clipboard.';
  }

  await Share.share({
    title: `PayMe ${details.amountFormatted} Request`,
    message,
  });
  return 'Payment message with expiration time shared.';
}

export async function shareOnWhatsApp(details: QrShareDetails): Promise<void> {
  const message = buildQrShareMessage(details);
  const encoded = encodeURIComponent(message);
  const waAppUrl = `whatsapp://send?text=${encoded}`;
  const waWebUrl = `https://wa.me/?text=${encoded}`;

  if (Platform.OS !== 'web') {
    const supported = await Linking.canOpenURL(waAppUrl).catch(() => false);
    if (supported) {
      await Linking.openURL(waAppUrl);
      return;
    }
  }

  await Linking.openURL(waWebUrl);
}
