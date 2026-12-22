// The one way a search box compares words: any case, accents ignored, so
// "cafe" finds "Café" and "CAFÉ" finds "cafe" (#2529).
export function searchKey(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
