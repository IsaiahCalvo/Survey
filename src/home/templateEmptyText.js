// What a template says before it has anything in it: once, with the button that
// fixes it. A category lives in a module, so the module comes first.
export function templateEmptyState(moduleCount) {
  return moduleCount === 0
    ? { line: 'No modules yet', description: 'A module is one part of a survey. It holds the Categories you check.', actionLabel: 'Add a module' }
    : { line: 'No Categories yet', description: 'Add what you check in this module, such as Doors.', actionLabel: 'Add a category' };
}
