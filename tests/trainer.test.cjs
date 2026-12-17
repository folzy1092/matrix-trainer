// node --test tests/trainer.test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const core = html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1].replace(/\nrender\(\);\s*$/, "\n");

function setup() {
  const storage = new Map();
  const element = () => ({ innerHTML: "", textContent: "", children: [], dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    appendChild(x) { this.children.push(x); },
    addEventListener() {}, setAttribute() {},
  });
  const nodes = new Map();
  const ctx = vm.createContext({
    window: {}, localStorage: { getItem: (id) => storage.get(id), setItem: (id, value) => storage.set(id, value) },
    document: { documentElement: { dataset: {} }, getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, element());
      return nodes.get(id);
    }, createElement: element },
  });
  vm.runInContext(core, ctx);
  vm.runInContext(ui, ctx);
  const evaluate = (source) => vm.runInContext(source, ctx);
  evaluate('CORE.setRand((() => { let n = 111; return () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296; })())');
  const task = evaluate("S.level = 3; newTask(); S.task");
  for (const step of task.steps) {
    step.el = element();
    step.built = true;
  }
  const inputs = task.inputs.map(() => element());
  const byInput = new Map(task.inputs.map((c, i) => ['input[data-id="' + c.id + '"]', inputs[i]]));
  ctx.inputsRoot = { querySelector: (sel) => byInput.get(sel), querySelectorAll: () => inputs };
  evaluate("S.root = inputsRoot");
  return { evaluate, task, inputs, saved: () => JSON.parse(storage.get("matrix-trainer-v1")), nodes };
}

test("решённая практическая задача не меняет зачёт и сообщение после показа решения", () => {
  const a = setup();
  const values = a.evaluate("S.task.inputs.map((cell) => CORE.fs(cell.ans))");
  a.inputs.forEach((input, i) => { input.value = values[i]; });
  a.evaluate("checkAll()");
  assert.match(a.nodes.get("msg").innerHTML, /решена и засчитана/);
  a.evaluate("showSolution(); checkAll()");
  assert.equal(a.saved().solved[3], 1);
  assert.equal(a.task.cheated, false);
  assert.match(a.nodes.get("msg").innerHTML, /решена и засчитана/);
  assert.ok(a.inputs.every((input) => input.readOnly));
  assert.equal(a.nodes.get("show-solution").disabled, true);
});

test("показ решения до ответа не начисляет прогресс и повторно не обрабатывает задачу", () => {
  const a = setup();
  a.evaluate("showSolution(); showSolution(); checkAll()");
  assert.equal(a.task.solved, true);
  assert.equal(a.task.cheated, true);
  assert.equal(a.saved().solved[3], 0);
  assert.match(a.nodes.get("msg").innerHTML, /не засчитана/);
  assert.ok(a.inputs.every((input) => input.readOnly));
});

test("синтетические задания: дроби, уникальные клетки и A·A⁻¹ для 2×2 и 3×3", () => {
  const a = setup();
  const checked = a.evaluate('(() => {' +
    'if (CORE.parseFrac("0.5").n !== 1 || CORE.parseFrac("0,5").d !== 2 || CORE.parseFrac("1/0") !== null) throw Error("fractions");' +
    'let count=0; for(let i=0;i<100;i++) for(let level=1;level<=6;level++) {' +
      'const t=CORE.GENERATORS[level](); if(new Set(t.inputs.map(c=>c.id)).size!==t.inputs.length) throw Error("repeated cell");' +
      'if(!t.inputs.every(c=>CORE.checkAnswer(c,CORE.fs(c.ans))==="ok")) throw Error("answer roundtrip");' +
      'if(level===4 || level===6) {' +
        'const A=t.grids.A.cells.map(row=>row.map(c=>c.given)); const inv=t.grids.inv.cells.map(row=>row.map(c=>c.ans));' +
        'if(!CORE.mmul(A,inv).every((row,r)=>row.every((value,c)=>CORE.feq(value,CORE.F(r===c?1:0))))) throw Error("not identity");' +
      '}' +
      'count++;' +
    '} return count;' +
  '})()');
  assert.equal(checked, 600);
});
