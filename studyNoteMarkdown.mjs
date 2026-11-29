/*! Markdown library notices are included in assets/study-note-markdown-LICENSES.txt. */
import MarkdownIt from 'markdown-it';
import TurndownService from 'turndown/lib/turndown.browser.cjs.js';
import { gfm } from 'turndown-plugin-gfm';

const markdown = new MarkdownIt({ html: false, breaks: true, linkify: true });
markdown.linkify.set({ fuzzyLink: false, fuzzyEmail: false });
const isWebLink = href => /^(?:https?:\/\/|mailto:)/iu.test(href);
const isImageMime = type => /^image\/(?:png|jpeg|gif|webp)$/iu.test(type);
const isImageSource = src => /^https?:\/\//iu.test(src) ||
    /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/]+=*$/iu.test(src);
markdown.validateLink = href => isWebLink(href) || isImageSource(href);
markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
    const token = tokens[index];
    if (!isWebLink(token.attrGet('href') || '')) return '<a>';
    token.attrSet('target', '_blank');
    token.attrSet('rel', 'noopener noreferrer');
    return renderer.renderToken(tokens, index, options);
};
const renderImage = markdown.renderer.rules.image;
markdown.renderer.rules.image = (tokens, index, options, env, renderer) => {
    const token = tokens[index];
    if (!isImageSource(token.attrGet('src') || '')) return markdown.utils.escapeHtml(token.content);
    token.attrSet('loading', 'lazy');
    token.attrSet('referrerpolicy', 'no-referrer');
    return renderImage(tokens, index, options, env, renderer);
};
markdown.renderer.rules.table_open = () => '<div class="study-note-table"><table>\n';
markdown.renderer.rules.table_close = () => '</table></div>\n';
markdown.core.ruler.after('inline', 'study_note_task_lists', ({ tokens, Token }) => {
    tokens.forEach((token, index) => {
        const paragraph = tokens[index + 1];
        const inline = tokens[index + 2];
        const first = inline?.children?.[0];
        if (token.type !== 'list_item_open' || paragraph?.type !== 'paragraph_open' || first?.type !== 'text') return;
        const match = /^\[([ xX])\][ \t]+/u.exec(first.content);
        if (!match) return;
        const checkbox = new Token('study_note_task_checkbox', '', 0);
        checkbox.meta = { checked: match[1] !== ' ' };
        first.content = first.content.slice(match[0].length);
        inline.children.unshift(checkbox);
    });
});
markdown.renderer.rules.study_note_task_checkbox = (tokens, index) => tokens[index].meta.checked
    ? '<span role="checkbox" aria-label="已完成" aria-checked="true">☑</span> '
    : '<span role="checkbox" aria-label="待完成" aria-checked="false">☐</span> ';

export const renderStudyNoteMarkdown = source => markdown.render(source);
export const hasStudyNoteMarkdown = source => /<(?:h[1-6]|strong|em|ul|ol|hr|table|img|blockquote|pre|code)\b/u
    .test(renderStudyNoteMarkdown(source));

const imageMarkdown = (src, alt, escape) => isImageSource(src)
    ? `![${escape(alt)}](<${src.replace(/[<>\s|]/gu, character => encodeURIComponent(character))}>)`
    : escape(alt);
export const studyNoteClipboardImage = async file => {
    if (!isImageMime(file.type)) return '';
    const src = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
    return imageMarkdown(src, '', value => value);
};

let clipboardConverter;
export const studyNoteClipboardToMarkdown = (source, document = globalThis.document) => {
    if (!document || !source) return '';
    const template = document.createElement('template');
    template.innerHTML = source;
    const content = template.content || template;
    for (const element of content.querySelectorAll('[role="separator"],div[class],span[class]')) {
        if (element.tagName === 'HR' || element.textContent.trim() || element.querySelector('img,input,table')) continue;
        const divider = element.getAttribute('role') === 'separator' ||
            /(?:^|\s)(?:divider|separator)(?:[-_][\w-]+)?(?=\s|$)/iu.test(element.getAttribute('class') || '');
        if (divider) element.parentNode.replaceChild(document.createElement('hr'), element);
    }
    // Chrome can copy bold and headings as styled spans or generic blocks.
    for (const element of content.querySelectorAll('[style],[role="heading"]')) {
        if (!/^(?:SPAN|P|DIV)$/u.test(element.tagName) || element.closest('pre,code')) continue;
        const weight = element.style.fontWeight;
        const bold = /^(?:bold|bolder)$/iu.test(weight) || Number(weight) >= 600;
        const italic = /^(?:italic|oblique)/iu.test(element.style.fontStyle);
        const heading = element.getAttribute('role') === 'heading';
        if (heading) {
            const level = Number(element.getAttribute('aria-level'));
            const replacement = document.createElement(Number.isInteger(level) && level>=1 && level<=6?'h'+level:'h2');
            while(element.firstChild)replacement.appendChild(element.firstChild);
            element.parentNode.replaceChild(replacement,element);
        } else if (bold || italic) {
            let wrapper = element;
            for (const tag of [bold && 'strong',italic && 'em'].filter(Boolean)) {
                const formatted = document.createElement(tag);
                while(wrapper.firstChild)formatted.appendChild(wrapper.firstChild);
                wrapper.appendChild(formatted);
                wrapper = formatted;
            }
        }
    }
    if (!content.querySelector('h1,h2,h3,h4,h5,h6,ol,ul,pre,code,blockquote,table,strong,b,em,i,a,s,del,hr,img')) return '';
    for (const table of content.querySelectorAll('table')) {
        const row = table.rows[0];
        if (!row?.cells.length) {
            table.remove();
            continue;
        }
        // A Chrome selection may contain table body rows only.
        if (![...row.cells].every(cell => cell.tagName === 'TH') && row.parentElement.tagName !== 'THEAD') {
            const head = document.createElement('thead');
            const header = head.appendChild(document.createElement('tr'));
            for (const cell of row.cells) header.appendChild(document.createElement('th'));
            table.insertBefore(head, table.firstChild);
        }
    }
    if (!clipboardConverter) {
        const tableCell = (cell, node) => (node === node.parentElement.firstElementChild ? '| ' : ' ') +
            cell.trim().replace(/\\?\|/gu, '\\|').replace(/\s*\n\s*/gu, ' ') + ' |';
        clipboardConverter = new TurndownService({
            headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-',
            blankReplacement: (_content, node) => /^(?:TH|TD)$/u.test(node.nodeName) ? tableCell('', node)
                : node.isBlock ? '\n\n' : ''
        });
        clipboardConverter.use(gfm);
        clipboardConverter.remove(['script', 'style', 'template', 'iframe', 'object', 'svg', 'noscript']);
        clipboardConverter.addRule('studyNoteImage', {
            filter: 'img',
            replacement: (_content, node) => imageMarkdown(node.getAttribute('src') || '',
                (node.getAttribute('alt') || '').replace(/\s+/gu, ' '), value => clipboardConverter.escape(value))
        });
        clipboardConverter.addRule('studyNoteTableCell', {
            filter: ['th', 'td'],
            replacement: tableCell
        });
    }
    return clipboardConverter.turndown(content);
};

export const STUDY_NOTE_MARKDOWN_STYLE = `
.study-note-markdown { color:#253046; font-size:.94rem; line-height:1.65; overflow-wrap:anywhere }
.study-note-markdown :is(p,ul,ol,blockquote,pre,.study-note-table,hr) { margin:0 0 .8em }
.study-note-markdown :is(h1,h2,h3,h4,h5,h6) { font-weight:700; line-height:1.3; margin:1em 0 .42em }
.study-note-markdown h1 { font-size:1.48em }
.study-note-markdown h2 { font-size:1.27em }
.study-note-markdown h3 { font-size:1.12em }
.study-note-markdown > :first-child { margin-top:0 }
.study-note-markdown ul { list-style:disc outside }
.study-note-markdown ol { list-style:decimal outside }
.study-note-markdown :is(ul,ol) { padding-inline-start:1.45em }
.study-note-markdown li > :is(ul,ol,p) { margin-bottom:.24em }
.study-note-markdown blockquote { border-inline-start:3px solid #aab8cd; padding-inline-start:.7em; color:#536178 }
.study-note-markdown code { font-size:.88em; background:#eef1f6; border-radius:.22em; padding:.1em .27em }
.study-note-markdown pre { direction:ltr; text-align:left; white-space:pre; overflow-x:auto; border-radius:.42em; background:#eef1f6; padding:.65em }
.study-note-markdown pre code { background:none; padding:0 }
.study-note-markdown a { color:#1d4ed8; text-decoration:underline }
.study-note-markdown img { max-width:100%; height:auto; vertical-align:middle }
.study-note-markdown .study-note-table { overflow-x:auto }
.study-note-markdown table { border-collapse:collapse; min-width:max-content; width:100% }
.study-note-markdown :is(th,td) { border:1px solid #d1dbe8; padding:.32em .55em }
.study-note-markdown th { background:#f2f5f9; font-weight:700 }
.study-note-markdown hr { border-top:1px solid #d1dbe8 }
`;
