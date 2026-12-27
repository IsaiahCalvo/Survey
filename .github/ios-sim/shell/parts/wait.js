// Six seconds for a slow Mac to draw what another program shows.
const until = Date.now() + 6000;
while (Date.now() < until) { /* wait */ }
