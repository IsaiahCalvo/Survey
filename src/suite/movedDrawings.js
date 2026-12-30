// A drawing of a walk or job that somebody moved to another Project, when the walk or job comes again (KAL-1055).
// movedDrawings in suiteArrival.js finds them. These are the words, for useConfirmDialog.
const quoted = (names) => (names.length > 2 ? `${names.length} projects` : names.map((name) => (name ? `“${name}”` : 'no project')).join(' and '));

/** Some moved, some are still here: back they come, with the crew's work, or new files take their place. */
export function movedBackAsk({ drawings, projects }) {
  const one = drawings.length === 1;
  const what = one ? `“${drawings[0].name.replace(/\.pdf$/i, '')}” is` : `${drawings.length} drawings of this job are`;
  return {
    title: one ? 'Move the drawing back?' : 'Move the drawings back?',
    message: `${what} now in ${quoted(projects.map((project) => project.name))}. Move ${one ? 'it' : 'them'} back here and update ${one ? 'it' : 'them'}, or add ${one ? 'a new file' : 'new files'} here with none of the work done there.`,
    confirmLabel: 'Add as new',
    saveLabel: 'Move back and update',
  };
}

/** They came in with no Project before, and now the job goes to one. */
export function movedInAsk({ drawings }, here) {
  const one = drawings.length === 1;
  const what = one ? `“${drawings[0].name.replace(/\.pdf$/i, '')}” is` : `${drawings.length} drawings of this job are`;
  return {
    title: one ? 'Move the drawing to the project?' : 'Move the drawings to the project?',
    message: `${what} already in Survey with no project. Move ${one ? 'it' : 'them'} to “${here}” and update ${one ? 'it' : 'them'}, or add ${one ? 'a new file' : 'new files'} there with none of the work done so far.`,
    confirmLabel: 'Add as new',
    saveLabel: 'Move and update',
  };
}

/** Opened with no Project again, and some of them are filed in one now. */
export function movedRestAsk({ drawings, projects }) {
  const one = drawings.length === 1;
  const what = one ? `“${drawings[0].name.replace(/\.pdf$/i, '')}” is` : `${drawings.length} drawings of this job are`;
  return {
    title: 'Keep the job in one project?',
    message: `${what} now in “${projects[0].name}”. Move the rest there and update them all, or add ${one ? 'a new file' : 'new files'} with no project and none of the work done there.`,
    confirmLabel: 'Add as new',
    saveLabel: 'Move and update',
  };
}

/** All of them went to one other Project. */
export const movedThereAsk = ({ projects }, here) => ({
  title: 'Update the drawings where they are now?',
  message: `The drawings of this job are now in “${projects[0].name}”. Update them there, or add this job again as new files in “${here}”.`,
  confirmLabel: 'Add as new',
  saveLabel: 'Update them there',
});

/** What a send of the whole Project to Plot leaves out. */
export function movedStaysWords(drawings) {
  if (!drawings.length) return '';
  const one = drawings.length === 1;
  const where = quoted([...new Set(drawings.map((drawing) => drawing.projectName))]);
  return `${one ? `“${drawings[0].name.replace(/\.pdf$/i, '')}” is` : `${drawings.length} drawings of this job are`} now in ${where}, so the work on ${one ? 'it' : 'them'} didn’t go to Plot. Send ${one ? 'it' : 'them'} from there.`;
}
