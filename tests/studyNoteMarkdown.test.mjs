import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {renderStudyNoteMarkdown,hasStudyNoteMarkdown,studyNoteClipboardToMarkdown} from '../studyNoteMarkdown.mjs';

const standalone=readFileSync(new URL('../語伴20260713.1-codex.js',import.meta.url),'utf8');
const start=standalone.indexOf('// BEGIN bundled study note Markdown');
const end=standalone.indexOf('// END bundled study note Markdown');
const embedded=vm.runInNewContext(standalone.slice(start,end)+'\nYubanStudyNoteMarkdown');
for(const [name,render] of [['web',renderStudyNoteMarkdown], ['Canvas',embedded.renderStudyNoteMarkdown]]){
    test('bare Chrome highlight URLs stay clickable with their full text fragment in '+name,()=>{
        const url='https://chatgpt.com/c/example#:~:text=ChatGPT%20%E8%AA%AA-,%E4%B8%80,-%E4%BB%8A';
        const html=render(url);
        assert.ok(html.includes('href="'+url+'" target="_blank" rel="noopener noreferrer"'));
        assert.doesNotMatch(render('`'+url+'`'),/<a\s/u);
        assert.doesNotMatch(render('javascript:alert(1) example.com'),/<a\s/u);
    });
    test('study note Markdown supports structured multilingual content and escapes imported HTML in '+name,()=>{
        const fixture=[
            '## 學習メモ', '', '- **單字**', '  - *العربية*', '- [x] 完成', '',
            '> 引用 `Café`', '', '| 名稱 | 値 |', '| --- | --- |', '| résumé | 5 |',
            '', '```js', 'const safe = "<img>";', '```', '',
            '[可靠連結](https://example.com/) [script](javascript:alert%281%29)',
            '<iframe src="https://example.com"></iframe>', '![保留替代文字](https://example.com/pixel)'
        ].join('\n');
        const html=render(fixture);
        assert.match(html,/<h2>學習メモ<\/h2>/u);
        assert.match(html,/<strong>單字<\/strong>\s*<ul>/u);
        assert.match(html,/<em>العربية<\/em>/u);
        assert.match(html,/aria-checked="true"/u);
        assert.match(html,/<blockquote>/u);
        assert.match(html,/<code>Café<\/code>/u);
        assert.match(html,/<th>名稱<\/th>/u);
        assert.match(html,/<code class="language-js">const safe = &quot;&lt;img&gt;&quot;/u);
        assert.match(html,/href="https:\/\/example.com\/" target="_blank" rel="noopener noreferrer"/u);
        assert.match(html,/保留替代文字/u);
        assert.match(html,/<img src="https:\/\/example.com\/pixel" alt="保留替代文字" loading="lazy" referrerpolicy="no-referrer"/u);
        assert.doesNotMatch(html,/<iframe|href="javascript:/u);
        const data='data:image/png;base64,AAAA';
        assert.match(render('![]('+data+')'),/<img src="data:image\/png;base64,AAAA"/u);
        assert.doesNotMatch(render('[link]('+data+') ![file](file:///private/picture.png) ![vector](data:image/svg+xml;base64,AAAA)'),/href=|<img/u);
    });
}
test('formatted browser clipboard input round-trips headings, tables and code blocks into Markdown',()=>{
    const require=createRequire(import.meta.url);
    const dom=createRequire(require.resolve('turndown'))('@mixmark-io/domino').createDocument();
    const html='<h2>學習</h2><ol><li><strong>日本語</strong></li></ol><table><thead><tr><th>題</th></tr></thead><tbody><tr><td><em>值</em></td></tr></tbody></table><pre><code class="language-js">let x = 1;</code></pre><script>hidden_script();</script>';
    const text=studyNoteClipboardToMarkdown(html,dom);
    assert.match(text,/^## 學習/mu);
    assert.match(text,/1\.\s+\*\*日本語\*\*/u);
    assert.match(renderStudyNoteMarkdown(text),/<td><em>值<\/em><\/td>/u);
    assert.match(text,/```js\nlet x = 1;/u);
    assert.doesNotMatch(text,/hidden_script/u);
    const styled=studyNoteClipboardToMarkdown('<div role="heading" aria-level="3">全文翻譯</div><p><span style="font-weight: 700">今と昔</span></p><ul><li>洋服</li></ul><hr>',dom);
    const rendered=renderStudyNoteMarkdown(styled);
    assert.match(rendered,/<h3>全文翻譯<\/h3>/u);
    assert.match(rendered,/<strong>今と昔<\/strong>/u);
    assert.match(rendered,/<li>洋服<\/li>/u);
    assert.match(rendered,/<hr>/u);
    assert.equal(studyNoteClipboardToMarkdown('<span>plain text</span>',dom),'');
    const selected=studyNoteClipboardToMarkdown('<h2>見出し</h2><p><strong>粗體</strong></p><ul><li>العربية</li></ul><div class="Divider-aIXBUs" style="height: 1px"></div><table></table><table><tr><td>第1欄 | a</td><td>café</td></tr></table><img src="https://example.com/image.png?x=1&amp;y=2" alt="圖例"><img src="blob:https://example.com/image" alt="臨時圖">',dom);
    const preview=renderStudyNoteMarkdown(selected);
    assert.match(preview,/<h2>見出し<\/h2>[\s\S]*<strong>粗體<\/strong>[\s\S]*<li>العربية<\/li>[\s\S]*<hr>/u);
    assert.match(preview,/<td>第1欄 \| a<\/td>\s*<td>café<\/td>/u);
    assert.match(preview,/<img src="https:\/\/example.com\/image.png\?x=1&amp;y=2" alt="圖例"/u);
    assert.doesNotMatch(preview,/blob:/u);
    assert.match(preview,/臨時圖/u);
    assert.equal(hasStudyNoteMarkdown('## 見出し\n\n- **café**'),true);
    assert.equal(hasStudyNoteMarkdown('見出し\n\ncafé'),false);
});
