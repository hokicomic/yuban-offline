/*! Markdown library notices are included in assets/study-note-markdown-LICENSES.txt. */
import MarkdownIt from 'markdown-it';
import TurndownService from 'turndown/lib/turndown.browser.cjs.js';
import { gfm } from 'turndown-plugin-gfm';

const markdown = new MarkdownIt({ html: false, breaks: true, linkify: true });
markdown.linkify.set({ fuzzyLink: false, fuzzyEmail: false });
markdown.validateLink = href => /^(?:https?:\/\/|mailto:)/iu.test(href);
markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
    tokens[index].attrSet('target', '_blank');
    tokens[index].attrSet('rel', 'noopener noreferrer');
    return renderer.renderToken(tokens, index, options);
};
markdown.renderer.rules.image = (tokens, index) => markdown.utils.escapeHtml(tokens[index].content);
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

let clipboardConverter;
export const studyNoteClipboardToMarkdown = (source, document = globalThis.document) => {
    if (!document || !/<(?:h[1-6]|[ou]l|pre|code|blockquote|table|strong|b|em|i|a|s|del|hr)(?=[\s>/])/iu.test(source)) return '';
    if (!clipboardConverter) {
        clipboardConverter = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
        clipboardConverter.use(gfm);
        clipboardConverter.remove(['script', 'style', 'template', 'iframe', 'object', 'svg', 'noscript']);
        clipboardConverter.addRule('imageDescription', {
            filter: 'img',
            replacement: (_content, node) => clipboardConverter.escape(node.getAttribute('alt') || '')
        });
    }
    const template = document.createElement('template');
    template.innerHTML = source;
    return clipboardConverter.turndown(template.content || template);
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
.study-note-markdown .study-note-table { overflow-x:auto }
.study-note-markdown table { border-collapse:collapse; min-width:max-content; width:100% }
.study-note-markdown :is(th,td) { border:1px solid #d1dbe8; padding:.32em .55em }
.study-note-markdown th { background:#f2f5f9; font-weight:700 }
.study-note-markdown hr { border-top:1px solid #d1dbe8 }
`;
