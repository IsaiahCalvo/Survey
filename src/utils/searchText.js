// The one way a search box compares words: any case, accents ignored, so
// "cafe" finds "Café" and "CAFÉ" finds "cafe" (#2529).
export function searchKey(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

// Hidden marks that flip the reading order (U+202E and its kin) made a saved
// word read as another one, so typed text drops them (#2543).
export function withoutTextFlips(value) {
  return String(value ?? '').replace(/[\u202A-\u202E\u2066-\u2069]/g, '');
}
