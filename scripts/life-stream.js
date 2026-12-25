'use strict';

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderParagraphs(text) {
  if (!text) return '';
  const lines = String(text).trim().split(/\n\s*\n/);
  return lines.map(line => `<p>${escapeHtml(line).replace(/\n/g, '<br>')}</p>`).join('\n        ');
}

function formatPageLabel(page) {
  if (!page) return '';
  const value = String(page).trim();
  if (!value) return '';
  return /^(第|p\.|pp\.)/i.test(value) ? value : `第 ${value} 页`;
}

function renderQuoteSource(note) {
  const book = note.book ? String(note.book).trim() : '';
  const author = note.author ? String(note.author).trim() : '';
  const pageLabel = formatPageLabel(note.page);
  if (!book && !author && !pageLabel) return '';

  const title = book ? (/^《.*》$/.test(book) ? book : `《${book}》`) : '';
  return `<p class="life-stream-cite">——${escapeHtml([title, author, pageLabel].filter(Boolean).join('，'))}</p>`;
}

function renderThought(note) {
  const thought = note.thought ? String(note.thought).trim() : '';
  if (!thought) return '';
  return `
        <div class="life-stream-thought">
          ${renderParagraphs(thought)}
        </div>`;
}

// The reader's own thought is left out on purpose: Douban gets quote + source.
function buildDoubanText(note) {
  const text = note.text ? String(note.text).trim() : '';
  const book = note.book ? String(note.book).trim() : '';
  const author = note.author ? String(note.author).trim() : '';
  const title = book ? (/^《.*》$/.test(book) ? book : `《${book}》`) : '';
  const source = [title, author, formatPageLabel(note.page)].filter(Boolean).join(' ');
  return [text, source ? `——${source}` : ''].filter(Boolean).join('\n');
}

function attributeValue(value) {
  return escapeHtml(String(value).replace(/\r\n?/g, '\n')).replace(/\n/g, '&#10;');
}

function renderCopyButton(note, category) {
  if (!note.book && category !== 'reading') return '';
  const copyText = buildDoubanText(note);
  if (!copyText) return '';

  return `<button type="button" class="life-quote-copy" data-copy="${attributeValue(copyText)}" aria-label="复制为豆瓣格式">复制为豆瓣格式</button>`;
}

function renderCopyScript() {
  return `<script>
  (() => {
    const COPY_LABEL = '复制为豆瓣格式';
    const COPIED_LABEL = '已复制';
    const FAILED_LABEL = '复制失败';

    const fallbackCopy = (value) => {
      const area = document.createElement('textarea');
      area.value = value;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-9999px';
      document.body.appendChild(area);
      area.select();
      area.setSelectionRange(0, area.value.length);
      const copied = document.execCommand('copy');
      document.body.removeChild(area);
      return copied;
    };

    document.addEventListener('click', async (event) => {
      const target = event.target;
      const button = target && target.closest ? target.closest('.life-quote-copy') : null;
      if (!button) return;

      const value = button.dataset.copy || '';
      if (!value) return;

      let copied = false;
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(value);
          copied = true;
        }
      } catch (error) {
        copied = false;
      }
      if (!copied) copied = fallbackCopy(value);

      button.textContent = copied ? COPIED_LABEL : FAILED_LABEL;
      button.classList.toggle('is-copied', copied);
      setTimeout(() => {
        button.textContent = COPY_LABEL;
        button.classList.remove('is-copied');
      }, 1600);
    });
  })();
  </script>`;
}

function generateNoteCard(note) {
  const category = note.category || 'observation';
  const badge = note.badge || (category === 'reading' ? '读书思考' : '日常观察');
  const badgeClass = category === 'reading' ? 'life-stream-badge is-reading' : 'life-stream-badge';
  const location = note.location ? `<span class="life-stream-location"><i class="fa fa-map-marker-alt" aria-hidden="true"></i> ${escapeHtml(note.location)}</span>` : '';
  const date = note.date || '';
  const hasQuoteSource = Boolean(note.book || note.author || note.page);
  const bodyHtml = renderParagraphs(note.text);
  const quoteHtml = hasQuoteSource
    ? `<blockquote class="life-stream-quote">\n          ${bodyHtml}\n        </blockquote>\n        ${renderQuoteSource(note)}`
    : bodyHtml;

  let mediaHtml = '';
  if (note.image) {
    mediaHtml = `
        <div class="life-stream-media">
          <img src="${escapeHtml(note.image)}" alt="手记附图" loading="lazy">
        </div>`;
  }

  let articleHtml = '';
  if (note.article) {
    const art = note.article;
    const artIcon = category === 'reading' ? 'fa fa-book-open' : 'fa fa-file-alt';
    const artType = art.type || (category === 'reading' ? '书评' : '观察长文');
    const artTime = art.time ? ` · ${escapeHtml(art.time)}` : '';
    articleHtml = `
        <a href="${escapeHtml(art.url)}" class="life-stream-article-embed">
          <div class="life-stream-article-embed-head">
            <h3 class="life-stream-article-embed-title">${escapeHtml(art.title)}</h3>
          </div>
          ${art.desc ? `<p class="life-stream-article-embed-desc">${escapeHtml(art.desc)}</p>` : ''}
          <div class="life-stream-article-embed-foot">
            <span class="life-stream-reading-capsule"><i class="${artIcon}" aria-hidden="true"></i> ${escapeHtml(artType)}${artTime}</span>
            <span class="life-stream-read-action">阅读全文 <i class="fa fa-arrow-right" aria-hidden="true"></i></span>
          </div>
        </a>`;
  }

  const tags = Array.isArray(note.tags) ? note.tags : [];
  const tagsHtml = tags.map(tag => `<span class="life-stream-tag">#${escapeHtml(tag)}</span>`).join('\n          ');
  const copyButtonHtml = renderCopyButton(note, category);
  const footerHtml = (tags.length > 0 || copyButtonHtml) ? `
      <footer class="life-stream-footer">
        ${tags.length > 0 ? `<div class="life-stream-tags">\n          ${tagsHtml}\n        </div>` : ''}
        ${copyButtonHtml}
      </footer>` : '';

  return `
    <!-- 手记卡片: ${escapeHtml(note.id || date)} -->
    <article class="life-stream-card" data-category="${escapeHtml(category)}">
      <header class="life-stream-header">
        <div class="life-stream-author-info">
          <div class="life-stream-avatar" aria-hidden="true">LD</div>
          <div class="life-stream-meta">
            <span class="life-stream-author-name">Lei Deng</span>
            <div class="life-stream-submeta">
              <time datetime="${escapeHtml(date)}">${escapeHtml(date)}</time>
              ${location ? `<span aria-hidden="true">·</span>\n              ${location}` : ''}
            </div>
          </div>
        </div>
        <span class="${badgeClass}">${escapeHtml(badge)}</span>
      </header>

      <div class="life-stream-body">
        ${quoteHtml}${renderThought(note)}${mediaHtml}${articleHtml}
      </div>

      ${footerHtml}
    </article>`;
}

hexo.extend.filter.register('after_render:html', function(html, locals) {
  const pagePath = String(locals?.path || locals?.page?.path || '').replace(/^\/+/, '');
  if (!pagePath.startsWith('life/index.html') && !pagePath.startsWith('life/')) {
    return html;
  }

  const dataPath = path.join(hexo.source_dir, '_data', 'notes.yml');
  if (!fs.existsSync(dataPath)) return html;

  try {
    const rawYaml = fs.readFileSync(dataPath, 'utf8');
    const notes = yaml.load(rawYaml) || [];

    const cardsHtml = notes.map(generateNoteCard).join('\n');
    const copyScript = renderCopyScript();
    const totalCount = notes.length;

    // Replace the stream container contents
    html = html.replace(
      /(<div class="life-stream-container" id="life-stream">)[\s\S]*?(<\/div>\s*<\/div>\s*<script>)/,
      (match, containerOpen) => `${containerOpen}\n${cardsHtml}\n${copyScript}\n  </div>\n</div>\n<script>`
    );

    // Update count in chips
    html = html.replace(
      /<span class="life-chip-count" id="chip-count">\d*<\/span>/,
      `<span class="life-chip-count" id="chip-count">${totalCount}</span>`
    );
  } catch (err) {
    hexo.log.error('life-stream generator error:', err);
  }

  return html;
});
