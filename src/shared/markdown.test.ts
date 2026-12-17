import { describe, expect, it } from 'vitest'
import { firstHeading, markdownToHtml } from './markdown'

describe('markdownToHtml', () => {
  it('writes headings, paragraphs and inline styles', () => {
    const html = markdownToHtml('# Title\n\nSome **bold**, *soft* and `code`.\nSecond line.')
    expect(html).toContain('<h1>Title</h1>')
    expect(html).toContain('<p>Some <strong>bold</strong>, <em>soft</em> and <code>code</code>.<br>Second line.</p>')
  })
  it('never lets markup through', () => {
    const html = markdownToHtml('Hello <script>alert(1)</script> <img src=x onerror=1>\n\n[x](javascript:alert(1)) ![p](javascript:1)')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('javascript:')
    expect(html).toContain('&lt;script&gt;')
  })
  it('keeps code as written', () => {
    const html = markdownToHtml('```js\nconst a = "<b>" && **x**\n```\n\nUse `a*b*c` here.')
    expect(html).toContain('<pre><code>const a = &quot;&lt;b&gt;&quot; &amp;&amp; **x**</code></pre>')
    expect(html).toContain('<code>a*b*c</code>')
  })
  it('nests lists and draws checkboxes', () => {
    const html = markdownToHtml('- one\n  - inner\n- two\n\n1. first\n2. second\n\n- [x] done\n- [ ] todo')
    expect(html).toContain('<ul><li>one<ul><li>inner</li></ul></li><li>two</li></ul>')
    expect(html).toContain('<ol><li>first</li><li>second</li></ol>')
    expect(html).toContain('<li class="task"><span class="box is-done"></span>done')
    expect(html).toContain('<li class="task"><span class="box"></span>todo')
  })
  it('builds tables with alignment', () => {
    const html = markdownToHtml('| City | People |\n|:--|--:|\n| Algiers | 3.4 M |\n| Oran | 1.5 M |')
    expect(html).toContain('<th>City</th><th style="text-align:right">People</th>')
    expect(html).toContain('<tr><td>Algiers</td><td style="text-align:right">3.4 M</td></tr>')
  })
  it('handles quotes, rules, links and page breaks', () => {
    const html = markdownToHtml('> quoted **text**\n\n---\n\n[site](https://example.com) and https://example.org/a.\n\n<!-- pagebreak -->')
    expect(html).toContain('<blockquote><p>quoted <strong>text</strong></p></blockquote>')
    expect(html).toContain('<hr>')
    expect(html).toContain('<a href="https://example.com">site</a>')
    expect(html).toContain('<a href="https://example.org/a">https://example.org/a</a>.')
    expect(html).toContain('<div class="pagebreak"></div>')
  })
  it('loads pictures from the web, and local ones only through the resolver', () => {
    const resolveImage = (src: string): string | null => (src === 'chart.png' ? 'file:///C:/w/chart.png' : null)
    const html = markdownToHtml('![a](https://example.com/a.png) ![b](chart.png) ![c](secret.txt)', { resolveImage })
    expect(html).toContain('<img src="https://example.com/a.png" alt="a">')
    expect(html).toContain('<img src="file:///C:/w/chart.png" alt="b">')
    expect(html).not.toContain('secret.txt')
    expect(markdownToHtml('![b](chart.png)')).not.toContain('<img')
  })
  it('leaves snake_case and maths alone', () => {
    expect(markdownToHtml('use my_var_name and 2 * 3 * 4')).toBe('<p>use my_var_name and 2 * 3 * 4</p>')
  })
})

describe('firstHeading', () => {
  it('finds the title', () => {
    expect(firstHeading('intro\n\n## The **Plan**\n\ntext')).toBe('The Plan')
    expect(firstHeading('no heading')).toBe('')
  })
})
