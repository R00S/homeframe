/**
 * A QR code drawn on a canvas, with the library fetched when one is first
 * drawn (December 2026): `qrcode` was 25 KB of the admin's first load for the
 * three places that draw one (pairing a phone, the tablet app, an account's
 * sign-in link).
 */

export interface QrOptions {
  width?: number;
  margin?: number;
}

export async function drawQr(canvas: HTMLCanvasElement, text: string, options: QrOptions): Promise<void> {
  const { default: QRCode } = await import('qrcode');
  await QRCode.toCanvas(canvas, text, options);
}
