/**
 * A hover look is for a mouse (SUITE-RULES, Hover: "Never on touch").
 *
 * A phone keeps :hover on what a finger last tapped, so the button stayed lit
 * after the tap. About 190 rules had no `@media (hover: hover)` of their own;
 * this gives it to every one of them in every stylesheet, where it stands.
 *
 * Left as they are: a rule that does more than paint (a tap on a photo shows
 * its Remove button through :hover), and :hover inside :is() or :not(), where
 * the other choices must still work under a finger.
 */
const HOVER = /(?<!\\):hover(?![\w-])/;
const IN_BRACKETS = /:(?:is|not|where|has)\((?:[^()]|\([^()]*\))*(?<!\\):hover(?![\w-])/;
const PAINT = /^(?:--.+|(?:background|border|outline|text-decoration|box-shadow|color|fill|stroke|cursor|transition|filter|transform|text-underline)(?:-.+)?)$/;
const FOR_A_MOUSE = /\((?:any-)?hover:|pointer:\s*fine/;

const mouseHover = () => ({
  postcssPlugin: 'mouse-hover',
  OnceExit(root, { AtRule }) {
    root.walkRules((rule) => {
      if (!HOVER.test(rule.selector) || rule.parent?.type === 'rule') return;
      for (let up = rule.parent; up; up = up.parent) if (up.type === 'atrule' && (FOR_A_MOUSE.test(up.params) || /keyframes$/.test(up.name))) return;
      if (!rule.nodes.every((node) => node.type === 'comment' || (node.type === 'decl' && PAINT.test(node.prop)))) return;
      const hovered = rule.selectors.filter((selector) => HOVER.test(selector) && !IN_BRACKETS.test(selector));
      if (!hovered.length) return;
      const others = rule.selectors.filter((selector) => !hovered.includes(selector));
      const media = new AtRule({ name: 'media', params: '(hover: hover)', source: rule.source });
      media.append(rule.clone({ selectors: hovered }));
      if (others.length) { rule.selectors = others; rule.after(media); } else rule.replaceWith(media);
    });
  },
});
mouseHover.postcss = true;
module.exports = mouseHover;
