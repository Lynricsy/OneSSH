import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import type { Extension } from '@codemirror/state'
import { tags as t } from '@lezer/highlight'

/** 语法着色：全部取图表序列令牌，浅深两套主题自动跟随 */
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.controlKeyword, t.moduleKeyword, t.definitionKeyword], color: 'var(--chart-5)' },
  { tag: [t.string, t.special(t.string), t.regexp, t.escape], color: 'var(--chart-7)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--chart-3)' },
  // 等宽字体未加载斜体，注释不用斜体
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--faint)' },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.variableName), t.definition(t.function(t.variableName))],
    color: 'var(--chart-2)',
  },
  { tag: [t.typeName, t.className, t.namespace, t.definition(t.typeName)], color: 'var(--chart-6)' },
  { tag: [t.propertyName, t.attributeName], color: 'var(--chart-1)' },
  { tag: [t.tagName], color: 'var(--chart-4)' },
  { tag: [t.punctuation, t.bracket, t.separator, t.meta, t.processingInstruction], color: 'var(--muted)' },
  { tag: t.heading, color: 'var(--text)', fontWeight: '600' },
  { tag: t.strong, fontWeight: '600' },
  { tag: t.link, color: 'var(--accent)', textDecoration: 'underline' },
  { tag: t.invalid, color: 'var(--danger)' },
])

/** 编辑器主题：界面颜色全部走设计令牌，与控制台浅色 / 深色同步 */
export function editorTheme(dark: boolean): Extension {
  return [
    EditorView.theme(
      {
        '&': { height: '100%', color: 'var(--text)', backgroundColor: 'var(--surface)', fontSize: '13px' },
        '.cm-scroller': { fontFamily: '"JetBrains Mono Variable", ui-monospace, monospace', lineHeight: '1.6' },
        '.cm-content': {
          fontFamily: '"JetBrains Mono Variable", ui-monospace, monospace',
          lineHeight: '1.6',
          caretColor: 'var(--accent)',
        },
        '.cm-gutters': { backgroundColor: 'var(--bg)', color: 'var(--faint)', borderRight: '1px solid var(--border)' },
        '.cm-activeLine': { backgroundColor: 'var(--neutral-soft)' },
        '.cm-activeLineGutter': { backgroundColor: 'var(--surface-2)' },
        '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
          backgroundColor: 'var(--accent-soft)',
        },
        '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)' },
        '.cm-searchMatch': { backgroundColor: 'var(--warning-soft)', outline: '1px solid var(--warning)' },
        '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'var(--accent-soft)' },
        '.cm-matchingBracket': { backgroundColor: 'var(--accent-soft)', outline: '1px solid var(--accent)' },
        '.cm-foldPlaceholder': { backgroundColor: 'var(--surface-2)', border: '1px solid var(--border)', color: 'var(--muted)' },
        '.cm-panels': { backgroundColor: 'var(--bg)', color: 'var(--text)' },
        '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border)' },
        '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--border)' },
        '.cm-tooltip': { backgroundColor: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' },
      },
      { dark },
    ),
    syntaxHighlighting(highlight),
  ]
}
