// A box or lasso being drawn owns Space: it switches between Window and
// Crossing (useSVGInteraction.js). The page view holds Space for panning, so it
// asks here first. Each page's layer holds with its own token.
const holders = new Set();

export function holdAreaSelect(token, on) {
  if (on) holders.add(token);
  else holders.delete(token);
}

export function areaSelectRunning() {
  return holders.size > 0;
}
