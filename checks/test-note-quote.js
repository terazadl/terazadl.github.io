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

const oldObservationNote = {
  id: 'old-observation-note',
  date: '2026-12-18',
  category: 'observation',
  badge: '日常观察',
  text: '旧手记正文',
  tags: ['日常']
};

const oldReadingNote = {
  id: 'old-reading-note',
  date: '2026-12-17',
  category: 'reading',
  badge: '读书思考',
  text: '旧读书手记正文',
  tags: ['读书思考']
};

check('quote fields render blockquote, citation, and copy buttons', () => {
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
    oldObservationNote,
    oldReadingNote
  ]);

  assert.strictEqual((html.match(/life-stream-quote/g) || []).length, 1, 'exactly one quote block');
  assert.ok(html.includes('——《测试书名》，测试作者，第 12 页'), 'citation rendered');
  assert.strictEqual((html.match(/class="life-quote-copy"/g) || []).length, 2, 'quote and reading notes get buttons');
  assert.ok(
    html.includes('data-copy="第一段&#10;&#10;第二段&#10;——《测试书名》 测试作者 第 12 页"'),
    'copy text includes sentence, book, author, and page'
  );
  assert.ok(html.includes('data-copy="旧读书手记正文"'), 'reading note without book copies just the sentence');
});

check('existing notes without quote fields stay plain text', () => {
  const html = renderNotes([oldObservationNote, oldReadingNote]);
  assert.ok(!html.includes('life-stream-quote'), 'old notes are not blockquotes');
  assert.ok(html.includes('旧手记正文'), 'old observation text still renders');
  assert.ok(html.includes('旧读书手记正文'), 'old reading text still renders');
  assert.strictEqual((html.match(/class="life-quote-copy"/g) || []).length, 1, 'only the reading note gets a button');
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
  assert.ok(
    html.includes('data-copy="引文 &lt;script&gt;alert(1)&lt;/script&gt;&#10;——《&lt;危险书名&gt;》 某人 第 12 页"'),
    'copy text escaped and page kept'
  );
  assert.ok(!html.includes('<script>alert(1)</script>'), 'raw script not emitted');
});

check('copy text omits missing fields without empty brackets', () => {
  const readingOnly = renderNotes([
    { id: 'reading-only', date: '2026-12-19', category: 'reading', text: '只有句子' }
  ]);
  assert.ok(readingOnly.includes('data-copy="只有句子"'), 'sentence only');
  assert.ok(!readingOnly.includes('——'), 'no attribution separator');
  assert.ok(!readingOnly.includes('《'), 'no empty book brackets');

  const authorPage = renderNotes([
    { id: 'author-page', date: '2026-12-19', category: 'reading', text: '句子', author: '作者', page: '12' }
  ]);
  assert.ok(authorPage.includes('data-copy="句子&#10;——作者 第 12 页"'), 'author and page without book');
  assert.ok(!authorPage.includes('《'), 'no empty book brackets');
});

check('page labels p. and pp. are kept', () => {
  const pNote = renderNotes([
    { id: 'p-note', date: '2026-12-19', text: '引文', book: '书名', page: 'p. 12' }
  ]);
  assert.ok(pNote.includes('data-copy="引文&#10;——《书名》 p. 12"'), 'p. label kept');

  const ppNote = renderNotes([
    { id: 'pp-note', date: '2026-12-18', text: '引文', book: '书名', page: 'pp. 12–15' }
  ]);
  assert.ok(ppNote.includes('data-copy="引文&#10;——《书名》 pp. 12–15"'), 'pp. label kept');
});

check('already-bracketed book is not double-wrapped', () => {
  const html = renderNotes([
    {
      id: 'bracketed-book',
      date: '2026-12-19',
      category: 'reading',
      text: '引文',
      book: '《书名》',
      author: '作者',
      page: '12'
    }
  ]);
  assert.ok(html.includes('data-copy="引文&#10;——《书名》 作者 第 12 页"'), 'copy text keeps one bracket pair');
  assert.ok(html.includes('——《书名》，作者，第 12 页'), 'cite keeps one bracket pair');
  assert.ok(!html.includes('《《书名》》'), 'book is not double-wrapped');
});

check('thought renders after the citation, outside the quote block', () => {
  const html = renderNotes([
    {
      id: 'thought-note',
      date: '2026-12-25',
      category: 'reading',
      text: '书中原文',
      book: '书名',
      thought: '感想一\n\n感想二 <b>x</b>',
      tags: ['读书思考']
    }
  ]);
  const quoteEnd = html.indexOf('</blockquote>');
  const cite = html.indexOf('class="life-stream-cite"');
  const thought = html.indexOf('class="life-stream-thought"');
  assert.ok(quoteEnd > -1 && quoteEnd < cite && cite < thought, 'order is quote, citation, thought');
  assert.ok(!html.slice(0, quoteEnd).includes('感想一'), 'thought is not inside the quote');
  assert.ok(html.includes('<p>感想一</p>'), 'first thought paragraph');
  assert.ok(html.includes('<p>感想二 &lt;b&gt;x&lt;/b&gt;</p>'), 'second paragraph, escaped');
  assert.ok(html.includes('data-copy="书中原文&#10;——《书名》"'), 'copy text excludes the thought');
});

check('empty or missing thought adds no markup', () => {
  const base = { id: 'n', date: '2026-12-25', category: 'reading', text: '引文', book: '书名', tags: [] };
  const missing = renderNotes([base]);
  assert.ok(!missing.includes('life-stream-thought'), 'no thought block');
  assert.strictEqual(renderNotes([{ ...base, thought: '' }]), missing, 'empty string renders the same');
  assert.strictEqual(renderNotes([{ ...base, thought: ' \n ' }]), missing, 'whitespace renders the same');
});

check('copy script works on mobile and gives feedback', () => {
  const html = renderNotes([oldReadingNote]);
  assert.ok(html.includes('navigator.clipboard'), 'clipboard API used');
  assert.ok(html.includes("document.execCommand('copy')"), 'execCommand fallback present');
  assert.ok(html.includes('已复制'), 'success feedback present');
  assert.ok(html.includes('复制失败'), 'failure feedback present');
  assert.ok(html.includes('1600'), 'feedback resets after a short delay');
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

check('add-note.js infers 摘句 when quote fields are present and badge is empty', () => {
  const note = runAddNote(['引文', '--book', '书名']);
  assert.strictEqual(note.category, 'reading');
  assert.strictEqual(note.badge, '摘句');
  assert.deepStrictEqual(note.tags, ['摘句']);
});

check('add-note.js writes thought only when it is given', () => {
  const note = runAddNote(['--text', '引文', '--book', '书名', '--thought', '-我的感想\n\n第二段']);
  assert.strictEqual(note.text, '引文');
  assert.strictEqual(note.thought, '-我的感想\n\n第二段');
  const empty = runAddNote(['--text', '引文', '--book', '书名', '--thought', '']);
  assert.ok(!Object.prototype.hasOwnProperty.call(empty, 'thought'), 'no thought field when empty');
});

check('add-note.js accepts text starting with a hyphen via --text', () => {
  const note = runAddNote(['--text', '-以连字符开头的引文']);
  assert.strictEqual(note.text, '-以连字符开头的引文');
});

// ---------------------------------------------------------------------------
// 3. Compiled CSS: the copy button must not fall back to browser defaults.
// ---------------------------------------------------------------------------
check('copy button styles are compiled', () => {
  const cssPath = path.join(repoRoot, 'public', 'css', 'main.css');
  assert.ok(fs.existsSync(cssPath), 'public/css/main.css exists (run hexo generate first)');
  const css = fs.readFileSync(cssPath, 'utf8');
  assert.ok(css.includes('.life-quote-copy'), 'copy button styles compiled');
  assert.ok(css.includes('.life-stream-footer'), 'footer styles compiled');
});

// ---------------------------------------------------------------------------
// 4. Workflow: inputs must go through env, and runs must serialize.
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
  assert.strictEqual(workflow.concurrency.queue, 'max', 'up to 100 pending runs wait instead of replacing one');
  assert.strictEqual(inputs.badge.default, '', 'empty badge lets add-note infer the badge');

  const step = workflow.jobs.publish.steps.find((item) => item.name === 'Add Note to source/_data/notes.yml');
  assert.ok(step, 'add-note step present');
  assert.ok(step.env && step.env.NOTE_TEXT, 'NOTE_TEXT is set through env');
  ['NOTE_LOCATION', 'NOTE_BADGE', 'NOTE_TAGS', 'NOTE_BOOK', 'NOTE_AUTHOR', 'NOTE_PAGE'].forEach((name) => {
    assert.ok(step.env[name] !== undefined, `${name} is set through env`);
  });
  assert.ok(step.run.includes('--text "$NOTE_TEXT"'), 'shell uses the quoted env variable');
  assert.ok(!step.run.includes('${{ inputs.'), 'run script does not interpolate inputs directly');
});

check('publish-note workflow passes thought through env', () => {
  const workflow = yaml.load(fs.readFileSync(path.join(repoRoot, '.github', 'workflows', 'publish-note.yml'), 'utf8'));
  const input = (workflow.on || workflow[true]).workflow_dispatch.inputs.thought;
  assert.ok(input, 'input thought present');
  assert.strictEqual(input.required, false, 'thought is optional');
  assert.strictEqual(input.default, '', 'thought defaults to empty');
  const step = workflow.jobs.publish.steps.find((item) => item.name === 'Add Note to source/_data/notes.yml');
  assert.strictEqual(step.env.NOTE_THOUGHT, '${{ inputs.thought }}');
  assert.ok(step.run.includes('--thought "$NOTE_THOUGHT"'), 'shell uses the quoted env variable');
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
