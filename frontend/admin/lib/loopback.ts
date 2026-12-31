/**
 * An address that is this computer wherever it is opened (#387): `localhost`,
 * `*.localhost`, 127.0.0.0/8 or ::1. On a new screen it is the screen itself,
 * so the admin never hands one to a screen as Homeframe's address.
 */

export function isLoopbackHost(host: string): boolean {
  const name = host.toLowerCase().replace(/^\[|\]$/g, '');
  return name === 'localhost' || name.endsWith('.localhost') || /^127\./.test(name) || name === '::1';
}

/** Whether a screen given this origin would only reach itself. */
export function isLoopback(origin: string): boolean {
  try {
    return isLoopbackHost(new URL(origin).hostname);
  } catch {
    return false;
  }
}
