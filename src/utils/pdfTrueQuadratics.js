import { PDFOperatorNames, appendBezierCurve } from 'pdf-lib';

/**
 * pdf-lib writes an SVG "Q" (one control point) as the PDF operator "v", which
 * is a different curve: "v" takes the current point as its first control point.
 * So a bent line came out flatter in the file than on the page, by up to a
 * ninth of its bend. PDF has no operator for a "Q"; this gives each one as the
 * "c" (two control points) that draws the very same curve.
 */
export function trueQuadratics(operators) {
  let point = { x: 0, y: 0 };
  let start = point;
  return operators.map((operator) => {
    const n = (operator.args || []).map((arg) => arg?.asNumber?.());
    switch (operator.name) {
      case PDFOperatorNames.MoveTo:
        point = { x: n[0], y: n[1] };
        start = point;
        return operator;
      case PDFOperatorNames.LineTo:
        point = { x: n[0], y: n[1] };
        return operator;
      case PDFOperatorNames.AppendBezierCurve:
        point = { x: n[4], y: n[5] };
        return operator;
      case PDFOperatorNames.ClosePath:
        point = start;
        return operator;
      case PDFOperatorNames.CurveToReplicateInitialPoint: {
        const [cx, cy, x, y] = n;
        const from = point;
        point = { x, y };
        return appendBezierCurve(
          from.x + (2 / 3) * (cx - from.x), from.y + (2 / 3) * (cy - from.y),
          x + (2 / 3) * (cx - x), y + (2 / 3) * (cy - y),
          x, y,
        );
      }
      default:
        return operator;
    }
  });
}
