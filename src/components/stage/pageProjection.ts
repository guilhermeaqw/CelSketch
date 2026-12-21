// A fitted finite page fits in the existing layer buffer. Keep that raster
// centred while panning, then move it at presentation time. Never move a
// cropped raster: scrolling would uncover pixels that were never painted.
export function pageProjection(matrix: DOMMatrix, width: number, height: number,
  pageWidth: number, pageHeight: number) {
  const {a,b,c,d} = matrix;
  if (b || c || !(a > 0 && a === d && a < 1)) return;
  const x = (width - a * pageWidth) / 2;
  const y = (height - d * pageHeight) / 2;
  if (!(x >= 1 && y >= 1)) return;
  return { matrix: new DOMMatrix([a,0,0,d,x,y]), dx: matrix.e-x, dy: matrix.f-y };
}
