// Plain code with nothing of the agent in it: the audio note drawer uses it too.

/**
 * Tells when someone starts and stops talking, from one loudness value per
 * short frame (root mean square of the samples, 0 to 1). It learns the
 * background noise while nobody talks (a site with a generator is never
 * quiet), and calls it speech when a frame is clearly louder than that.
 *
 * push(level) returns:
 *   'start'   speech began (include the frames kept from just before it),
 *   'end'     speech ended after a pause; send the clip,
 *   'discard' it was only a short noise (a door bang, a cough),
 *   null      nothing changed.
 *
 * coldMs: for this long after it is made the gate has heard no quiet yet, so
 * a voice already talking would be learned as the noise and its first words
 * dropped (#2234). In that time it judges by how much the level moves: a
 * voice dips between syllables, a machine does not. `cold` is true while it
 * does, and a start then means the clip began with the first frame.
 */
export function createSpeechGate({
  frameMs = 20,
  startMs = 140,
  endSilenceMs = 1100,
  minSpeechMs = 350,
  maxMs = 30_000,
  burstMs = 100,
  ratio = 2.6,
  minLevel = 0.012,
  floorMs = 3000,
  dropMs = 300,
  coldMs = 0,
  coldRatio = 4,
} = {}) {
  const frames = (ms) => Math.max(1, Math.round(ms / frameMs));
  const startFrames = frames(startMs);
  const endFrames = frames(endSilenceMs);
  const minSpeechFrames = frames(minSpeechMs);
  const maxFrames = frames(maxMs);
  const burstFrames = frames(burstMs);
  let floor = null;
  let talking = false;
  let loudRun = 0;
  let quietRun = 0;
  let length = 0;
  let speechFrames = 0;
  // Loud frames after a pause that may only be a bang (a hammer, a door):
  // they count as speech once they last longer than a bang does.
  let pendingLoud = 0;

  // The floor is the middle (median) of the last few seconds of non-speech
  // levels. A running average that rose slowly and fell fast sat below the
  // middle of a noise that swells (a saw, people talking), so the swells
  // read as speech and the gate never closed.
  // When a machine stops, the old loud levels would hold the median up for
  // seconds, long enough to miss a command spoken right after (and then learn
  // that command as noise). A short run far under the floor resets it.
  const recent = [];
  const recentFrames = frames(floorMs);
  const dropFrames = frames(dropMs);
  let dropRun = 0;
  const learn = (level) => {
    recent.push(level);
    if (recent.length > recentFrames) recent.shift();
    dropRun = floor != null && level < floor / 4 ? dropRun + 1 : 0;
    if (dropRun >= dropFrames) {
      recent.splice(0, recent.length - dropRun);
      dropRun = 0;
    }
    const sorted = recent.slice().sort((a, b) => a - b);
    floor = sorted[Math.floor(sorted.length / 2)];
  };

  // Every level since the gate was made, while it is cold or in a clip that
  // started cold; null once it has settled.
  const coldFrames = coldMs > 0 ? frames(coldMs) : 0;
  let cold = coldFrames ? [] : null;
  // The quietest tenth so far stands in for the floor: between syllables a
  // voice falls to the noise under it.
  const coldFloor = () => cold.slice().sort((a, b) => a - b)[Math.floor(cold.length * 0.1)];
  // How many of the frames so far were loud once they hold a voice, else 0.
  const heardCold = () => {
    const bar = Math.max(minLevel, coldFloor() * coldRatio);
    let run = 0;
    let longest = 0;
    let loudFrames = 0;
    for (const v of cold) {
      run = v > bar ? run + 1 : 0;
      if (run) loudFrames += 1;
      longest = Math.max(longest, run);
    }
    return longest >= startFrames ? loudFrames : 0;
  };

  return {
    get talking() { return talking; },
    get floor() { return floor; },
    get cold() { return cold !== null && !talking; },
    reset() {
      talking = false; loudRun = 0; quietRun = 0; length = 0; speechFrames = 0; pendingLoud = 0;
    },
    push(level) {
      const value = Number.isFinite(level) ? Math.max(0, level) : 0;
      // The browser's empty buffers before the mic's first sound are not a quiet room.
      if (cold && !cold.length && value === 0) return null;
      if (cold) {
        cold.push(value);
        // Only ever down: a long loud word must not become the floor.
        if (talking) floor = Math.min(floor, coldFloor());
      }
      const loud = value > Math.max(minLevel, (floor ?? value) * ratio);
      if (!talking) {
        if (cold) {
          const loudFrames = heardCold();
          if (loudFrames) {
            talking = true;
            length = cold.length;
            speechFrames = loudFrames;
            quietRun = 0;
            loudRun = 0;
            floor = coldFloor();
            return 'start';
          }
          if (cold.length >= coldFrames) cold = null;
        }
        if (loud) {
          loudRun += 1;
          if (loudRun >= startFrames) {
            talking = true;
            length = loudRun;
            speechFrames = loudRun;
            quietRun = 0;
            return 'start';
          }
        } else {
          loudRun = 0;
          learn(value);
        }
        return null;
      }
      length += 1;
      if (loud) {
        pendingLoud += 1;
        if (pendingLoud > burstFrames || quietRun === 0) {
          speechFrames += pendingLoud;
          pendingLoud = 0;
          quietRun = 0;
        }
      } else {
        quietRun += 1 + pendingLoud;
        pendingLoud = 0;
      }
      if (quietRun >= endFrames || length >= maxFrames) {
        const enough = speechFrames >= minSpeechFrames;
        if (cold) {
          // The quiet that ended the clip is the first real noise heard.
          const heard = quietRun >= endFrames ? cold.slice(-quietRun) : [coldFloor()];
          recent.length = 0;
          heard.forEach(learn);
          cold = null;
        }
        this.reset();
        return enough ? 'end' : 'discard';
      }
      return null;
    },
  };
}
