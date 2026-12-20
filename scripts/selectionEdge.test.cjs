const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const vertices = require('../src/components/stage/selectionVertices.ts');
const { selectionEdgeVertex, insertSelectionVertex, moveSelectionVertex } = vertices;

const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];

test('click projects onto the closest closing edge and preserves other polygons', () => {
  const other = square.map(({ x, y }) => ({ x: x + 200, y }));
  const polygons = [square, other];
  const vertex = selectionEdgeVertex(polygons, { x: 198, y: 40 });
  assert.deepEqual(vertex, { poly: 1, index: 4, point: { x: 200, y: 40 } });
  const next = insertSelectionVertex(polygons, vertex);
  assert.equal(next[0], square);
  assert.deepEqual(next[1], [...other, vertex.point]);
  assert.equal(other.length, 4);
});

test('existing corners and contours at the editing limit get no extra vertex', () => {
  assert.equal(selectionEdgeVertex([square], square[0]), null);
  const full = Array(vertices.MAX_EDITABLE_SELECTION_VERTICES / square.length).fill(square);
  assert.equal(selectionEdgeVertex(full, { x: 50, y: 0 }), null);
});

// Render the component once with lightweight hooks to exercise the actual SVG
// handlers without a browser. The ref holds the pointer across all events.
function loadOutline() {
  const file = path.join(__dirname, '../src/components/stage/SelectionOutline.tsx');
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 }
  });
  const hooks = { useMemo: fn => fn(), useRef: current => ({ current }), useEffect() {} };
  const exports = {};
  const imports = { react: hooks, './selectionVertices': vertices, 'react/jsx-runtime': require('react/jsx-runtime') };
  new Function('require', 'exports', outputText)(name => imports[name], exports);
  return exports.SelectionOutline;
}

function findEdge(node) {
  if (Array.isArray(node)) return node.map(findEdge).find(Boolean);
  if (!node?.props) return;
  if ('data-selection-edge' in node.props) return node.props;
  return findEdge(node.props.children);
}

test('insert and drag share one editing interval even when capture loss follows release', () => {
  const SelectionOutline = loadOutline();
  for (const finish of ['onPointerUp', 'onPointerCancel', 'onLostPointerCapture']) {
    let polygons = [square];
    const calls = [];
    const svg = SelectionOutline({
      scene: { canvasWidth: 400, canvasHeight: 300, zoom: 2 },
      polygons, editable: true, inverted: true,
      mapPoint: (x, y) => ({ x: x / 2, y: y / 2 }),
      onEditing: value => calls.push(value),
      onInsertVertex: vertex => {
        calls.push('insert');
        polygons = insertSelectionVertex(polygons, vertex);
      },
      onMoveVertex: (poly, index, point) => {
        calls.push('move');
        polygons = moveSelectionVertex(polygons, poly, index, point);
      }
    });
    const edge = findEdge(svg);
    assert.ok(!edge.d.includes('H400'));
    const event = {
      pointerId: 7, button: 0, clientX: 100, clientY: 4,
      currentTarget: { ownerSVGElement: { setPointerCapture: id => calls.push(id) } },
      preventDefault() {}, stopPropagation() {}
    };
    edge.onPointerDown({ ...event, shiftKey: true });
    edge.onPointerDown(event);
    assert.deepEqual(polygons[0][1], { x: 50, y: 0 });
    svg.props.onPointerUp({ pointerId: 8 });
    svg.props.onPointerMove({ ...event, clientY: 20 });
    svg.props.onPointerMove({ ...event, clientY: 60 });
    svg.props[finish](event);
    svg.props.onLostPointerCapture(event);
    assert.deepEqual(calls, [7, true, 'insert', 'move', 'move', false]);
    assert.deepEqual(polygons[0], [square[0], { x: 50, y: 30 }, ...square.slice(1)]);
  }
});

test('Alt click removes a single point without starting a drag and keeps triangles intact', () => {
  let polygons = [square, square];
  const svg = loadOutline()({
    scene: {canvasWidth:400,canvasHeight:300,zoom:1}, polygons, editable:true,
    mapPoint:()=>square[0], onMoveVertex:()=>assert.fail(),
    onRemoveVertex: v=>{ polygons=vertices.removeSelectionVertex(polygons,v); }
  });
  function vertex(node) {
    if (Array.isArray(node)) return node.map(vertex).find(Boolean);
    if (!node?.props) return;
    if (node.props['data-selection-vertex']==='1:2') return node.props.children[0].props;
    return vertex(node.props.children);
  }
  const event={button:0,altKey:true,preventDefault(){},stopPropagation(){}};
  vertex(svg).onPointerDown(event);
  assert.equal(polygons[0],square);
  assert.deepEqual(polygons[1],[square[0],square[1],square[3]]);
  const saved=polygons;
  vertex(svg).onPointerDown(event);
  assert.equal(polygons,saved);
});
