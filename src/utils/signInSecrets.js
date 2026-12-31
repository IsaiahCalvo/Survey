// The one-time secrets of a sign-in with Google or Microsoft. No imports: the
// site's functions use it too.

export const base64Url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const secret = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));
export const sha256 = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
export const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
