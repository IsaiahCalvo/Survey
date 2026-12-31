// A plain name for the device a passkey was made on.
export function thisDevice(browser = window.navigator) {
  const agent = String(browser?.userAgent || '');
  if (/iPhone/.test(agent)) return 'iPhone';
  // An iPad says it is a Mac, but a Mac has no touch screen.
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && browser?.maxTouchPoints > 1)) return 'iPad';
  if (/Android/.test(agent)) return 'Android';
  if (/CrOS/.test(agent)) return 'Chromebook';
  if (/Macintosh/.test(agent)) return 'Mac';
  if (/Windows/.test(agent)) return 'Windows';
  return /Linux/.test(agent) ? 'Linux' : 'this device';
}
