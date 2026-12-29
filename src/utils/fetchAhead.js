// Code fetched before anyone asked for it (KAL-1052). When it can't come (the
// first seconds after the internet is back, a weak Wi-Fi), nothing on screen is
// broken, so main.jsx must not reload the page over the person's work.
let ahead = 0;

export const isFetchingAhead = () => ahead > 0;

export async function fetchAhead(importer) {
  ahead += 1;
  try {
    return await importer();
  } finally {
    ahead -= 1;
  }
}
