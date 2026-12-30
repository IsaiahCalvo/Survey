/**
 * A phone with a pen gets a finger's sizes (KAL-1018, KAL-1056).
 *
 * Chrome on Android lists a screen that also takes a pen (Galaxy Ultra) as a
 * pen only, so "(pointer: coarse)" says no there and every bigger button for a
 * finger stayed small. Nothing on such a screen hovers, and a computer's mouse
 * does. This makes each style rule for a finger answer to "(hover: none)" too,
 * so no rule has to say it twice. The code asks the same with
 * matchMedia('(pointer: coarse), (hover: none)').
 *
 * The phone layout's own rule (src/utils/layoutMode.js) names both already and
 * is left as written. The same file sits in Survey and in Walkthru (apps/web).
 */
const COARSE = /\(\s*pointer\s*:\s*coarse\s*\)/;
const NOT_COARSE = /\(\s*not\s*\(\s*pointer\s*:\s*coarse\s*\)\s*\)/;
const NO_HOVER = /\(\s*hover\s*:\s*none\s*\)/;

const penPhone = () => ({
  postcssPlugin: 'pen-phone',
  OnceExit(root) {
    root.walkAtRules('media', (rule) => {
      if (!COARSE.test(rule.params) || /device-(?:width|height)/.test(rule.params)) return;
      const out = [];
      for (const part of rule.params.split(',').map((text) => text.trim())) {
        if (NOT_COARSE.test(part)) {
          out.push(NO_HOVER.test(part) ? part : part.replace(NOT_COARSE, '$& and (not (hover: none))'));
          continue;
        }
        out.push(part);
        if (COARSE.test(part)) {
          out.push(NO_HOVER.test(part)
            ? part.replace(COARSE, '(hover: none)').replace(/\(hover: none\) and \(hover: none\)/, '(hover: none)')
            : part.replace(COARSE, '(hover: none)'));
        }
      }
      rule.params = [...new Set(out)].join(', ');
    });
  },
});
penPhone.postcss = true;
module.exports = penPhone;
