'use strict';

// Regression checks for the life-stream quote fields and the mobile
// publish workflow. The renderer is exercised through the real Hexo
// after_render:html filter with a temporary notes.yml, and add-note.js is
// run against a throwaway copy so the repository data is never touched.

const assert = require('assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const yaml = require('js-yaml');

const repoRoot = path.resolve(__dirname, '..');
const tmpDirs = [];

function makeTempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

let passed = 0;
const failures = [];
function check(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failures.push(`${name}: ${e.message}`);
  }
}

// ---------------------------------------------------------------------------
// 1. Renderer: quote fields become a blockquote plus a cite line.
// ---------------------------------------------------------------------------
const sourceDir = makeTempDir('life-stream-source-');
fs.mkdirSync(path.join(sourceDir, '_data'), { recursive: true });
const notesPath = path.join(sourceDir, '_data', 'notes.yml');

let captured = null;
global.hexo = {
  source_dir: sourceDir,
  extend: {
    filter: {
      register(name, fn) {
        captured = { name, fn };
      }
    }
  },
  log: { error: (...args) => console.error(...args) }
};

require('../scripts/life-stream.js');
assert.ok(captured, 'life-stream filter did not register');
assert.strictEqual(captured.name, 'after_render:html');

const pageHtml = `<div class="life-stream-container" id="life-stream">
    <!-- LIFE_STREAM_AUTO_GENERATED -->
  </div>
</div>
<script>
  const chips = document.querySelectorAll('.life-chip');
</script>
<span class="life-chip-count" id="chip-count">0</span>`;

function renderNotes(notes) {
  fs.writeFileSync(notesPath, yaml.dump(notes, { lineWidth: -1 }));
  return captured.fn(pageHtml, { path: 'life/index.html' });
}

const oldNote = {
  id: 'old-note',
  date: '2026-12-18',
  category: 'observation',
  badge: '日常观察',
  text: '旧手记正文',
  tags: ['日常']
};

check('quote fields render blockquote and citation', () => {
  const html = renderNotes([
    {
      id: 'quote-note',
      date: '2026-12-19',
      category: 'reading',
      badge: '摘句',
      text: '第一段\n\n第二段',
      book: '测试书名',
      author: '测试作者',
      page: '12',
      tags: ['摘句']
    },
    oldNote
  ]);

  assert.strictEqual((html.match(/life-stream-quote/g) || []).length, 1, 'exactly one quote block');
  assert.ok(html.includes('——《测试书名》，测试作者，第 12 页'), 'citation rendered');
});

check('existing notes without quote fields stay plain text', () => {
  const html = renderNotes([oldNote]);
  assert.ok(!html.includes('life-stream-quote'), 'old note is not a blockquote');
  assert.ok(html.includes('旧手记正文'), 'old note text still renders');
});

check('page formats and html escaping', () => {
  const html = renderNotes([
    {
      id: 'escape-note',
      date: '2026-12-19',
      category: 'reading',
      badge: '摘句',
      text: '引文 <script>alert(1)</script>',
      book: '<危险书名>',
      author: '某人',
      page: '第 12 页',
      tags: []
    }
  ]);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'text escaped');
  assert.ok(html.includes('《&lt;危险书名&gt;》'), 'book escaped');
  assert.ok(html.includes('第 12 页'), 'page kept as written');
  assert.ok(!html.includes('<script>alert(1)</script>'), 'raw script not emitted');
});

check('page labels p. and pp. are kept', () => {
  const html = renderNotes([
    { id: 'p-note', date: '2026-12-19', text: '引文', book: '书名', page: 'p. 12' },
    { id: 'pp-note', date: '2026-12-18', text: '引文', book: '书名', page: 'pp. 12–15' }
  ]);
  assert.ok(html.includes('p. 12'), 'p. label kept');
  assert.ok(html.includes('pp. 12–15'), 'pp. label kept');
});

// ---------------------------------------------------------------------------
// 2. add-note.js: new fields are written, old behavior is unchanged.
// ---------------------------------------------------------------------------
function runAddNote(args) {
  const dir = makeTempDir('add-note-');
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.mkdirSync(path.join(dir, 'source', '_data'), { recursive: true });
  fs.copyFileSync(path.join(repoRoot, 'scripts', 'add-note.js'), path.join(dir, 'scripts', 'add-note.js'));
  fs.writeFileSync(path.join(dir, 'source', '_data', 'notes.yml'), '[]\n');

  const result = spawnSync(process.execPath, [path.join(dir, 'scripts', 'add-note.js'), ...args, '--no-build'], {
    encoding: 'utf8',
    env: { ...process.env, NODE_PATH: path.join(repoRoot, 'node_modules') }
  });
  assert.strictEqual(result.status, 0, result.stderr || result.stdout);

  const notes = yaml.load(fs.readFileSync(path.join(dir, 'source', '_data', 'notes.yml'), 'utf8')) || [];
  return notes[0];
}

check('add-note.js writes book/author/page', () => {
  const note = runAddNote([
    '引文第一行\n第二行',
    '--book', '置身事内',
    '--author', '兰小欢',
    '--page', '12',
    '--badge', '摘句',
    '--tags', '摘句,测试'
  ]);
  assert.strictEqual(note.text, '引文第一行\n第二行');
  assert.strictEqual(note.book, '置身事内');
  assert.strictEqual(note.author, '兰小欢');
  assert.strictEqual(note.page, '12');
  assert.strictEqual(note.category, 'reading');
  assert.strictEqual(note.badge, '摘句');
  assert.deepStrictEqual(note.tags, ['摘句', '测试']);
});

check('add-note.js keeps the old default behavior', () => {
  const note = runAddNote(['旧手记']);
  assert.strictEqual(note.category, 'observation');
  assert.strictEqual(note.badge, '日常观察');
  assert.deepStrictEqual(note.tags, ['日常观察']);
  assert.ok(!Object.prototype.hasOwnProperty.call(note, 'book'), 'no book field');
  assert.ok(!Object.prototype.hasOwnProperty.call(note, 'author'), 'no author field');
  assert.ok(!Object.prototype.hasOwnProperty.call(note, 'page'), 'no page field');
});

// ---------------------------------------------------------------------------
// 3. Workflow: inputs must go through env, and runs must serialize.
// ---------------------------------------------------------------------------
check('publish-note workflow passes inputs through env', () => {
  const workflowPath = path.join(repoRoot, '.github', 'workflows', 'publish-note.yml');
  const workflow = yaml.load(fs.readFileSync(workflowPath, 'utf8'));
  const trigger = workflow.on || workflow[true];
  const inputs = trigger.workflow_dispatch.inputs;

  ['book', 'author', 'page'].forEach((name) => {
    assert.ok(inputs[name], `input ${name} present`);
  });

  assert.ok(workflow.concurrency, 'concurrency block present');
  assert.ok(String(workflow.concurrency.group).includes('publish-note'), 'concurrency group names the workflow');
  assert.strictEqual(workflow.concurrency['cancel-in-progress'], false, 'runs queue instead of cancelling');

  const step = workflow.jobs.publish.steps.find((item) => item.name === 'Add Note to source/_data/notes.yml');
  assert.ok(step, 'add-note step present');
  assert.ok(step.env && step.env.NOTE_TEXT, 'NOTE_TEXT is set through env');
  ['NOTE_LOCATION', 'NOTE_BADGE', 'NOTE_TAGS', 'NOTE_BOOK', 'NOTE_AUTHOR', 'NOTE_PAGE'].forEach((name) => {
    assert.ok(step.env[name] !== undefined, `${name} is set through env`);
  });
  assert.ok(step.run.includes('"$NOTE_TEXT"'), 'shell uses the quoted env variable');
  assert.ok(!step.run.includes('${{ inputs.'), 'run script does not interpolate inputs directly');
});

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
for (const dir of tmpDirs) {
  fs.rmSync(dir, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`FAIL: ${failures.length} check(s) failed`);
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}

console.log(`PASS: ${passed} quote-note checks`);
