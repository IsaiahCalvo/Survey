import { failureReason } from './failureWords.js';

// A server's or parser's own words never reach a toast (#2545): "Unterminated
// string in JSON at position 10", a raw response body, "duplicate key value
// violates unique constraint ...". Our own sentences pass through as they are.
const RAW = [
  /^\s*[{[<]|^\s*"[^"]*"?\s*$/, // a raw body (our own sentences may start with a "file name")
  /\bJSON\b|unexpected (token|end)|unterminated/i,
  /violates|duplicate key|constraint|syntax error|does not exist|schema cache|invalid input|PGRST/i,
  /permission denied for|row-level security/i,
];

export function isRawError(message) {
  const text = String(message ?? '').trim();
  return !text || RAW.some((re) => re.test(text));
}

export function plainRequestError(message) {
  return isRawError(message) ? 'Try again.' : failureReason(String(message));
}
