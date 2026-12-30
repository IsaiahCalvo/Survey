/**
 * A finger's press shows at once (SUITE-RULES, Pressed: "at once").
 *
 * Chrome puts :active on a touched button only when the finger lifts, and an
 * iPhone only with a touch listener on the page. src/utils/glyphOnlyButtons.js
 * (Survey's; Walkthru carries a copy) marks the button under a finger with
 * data-press from touch to lift. This makes every pressed look in every
 * stylesheet answer to that mark as well as to :active, so no rule has to be
 * written twice. The weight of a rule stays the same.
 *
 * The same file sits in Survey and in Walkthru (apps/web).
 */
// Not the ":active" inside a Tailwind class name ("\:active").
const ACTIVE = /(?<!\\):active(?![\w-])/g;

const fingerPress = () => ({
  postcssPlugin: 'finger-press',
  OnceExit(root) {
    root.walkRules((rule) => {
      if (rule.selector.includes(':active')) rule.selector = rule.selector.replace(ACTIVE, ':is(:active, [data-press])');
    });
  },
});
fingerPress.postcss = true;
module.exports = fingerPress;
