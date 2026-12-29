/**
 * QR Code Generator for PrintOk
 * Produces real scannable QR codes encoding the customer upload URL.
 */
// The server build by name. A Worker bundle resolves plain 'qrcode' to its browser
// build, which draws on a <canvas> and so failed every shop registration.
// @ts-ignore -- @types/qrcode only describes the package root
import QRCode from 'qrcode/lib/server';

/**
 * Generate a real scannable QR code as a PNG Data URI.
 * @param targetUrl The full URL the QR code should encode (e.g. customer upload page)
 * @returns Base64-encoded PNG Data URI string
 */
export async function generateQrCodeDataUrl(targetUrl: string): Promise<string> {
  return QRCode.toDataURL(targetUrl, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 300,
    color: {
      dark: '#0d0d0d',
      light: '#ffffff',
    },
  });
}
