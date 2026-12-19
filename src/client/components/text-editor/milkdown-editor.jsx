/**
 * Milkdown (https://milkdown.dev) wrapper for the markdown note editor.
 *
 * Milkdown is a WYSIWYG markdown editor on top of ProseMirror: the editor
 * surface is the rendered document, and the markdown source is produced by
 * its serializer on every change (listener plugin). This component bridges
 * that lifecycle into the controlled `value/onChange` contract SimpleEditor
 * already uses, so the save flow (ctrl+s, dirty dot, version check) keeps
 * working unchanged.
 *
 * The `value` prop stays the single source of truth for the app (tab.text),
 * but it is only pushed INTO the editor when it changed outside the editor
 * (initial load, revert, reopened file) — pushing every keystroke back would
 * fight the cursor. The listener debounce keeps markdownUpdated from firing
 * per keystroke, matching the app's typing -> dirty -> save cadence.
 */

import { memo, useEffect, useRef } from 'react'
import { Milkdown, MilkdownProvider, useEditor } from '@milkdown/react'
import { Editor, rootCtx, defaultValueCtx } from '@milkdown/kit/core'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { gfm } from '@milkdown/kit/preset/gfm'
import { history } from '@milkdown/kit/plugin/history'
import { listener, listenerCtx, listenerConfigCtx } from '@milkdown/kit/plugin/listener'
import { getMarkdown, replaceAll } from '@milkdown/kit/utils'
import '@milkdown/kit/prose/view/style/prosemirror.css'

// editor.status is an enum of plain strings; EditorStatus.Created === 'Created'
const editorCreated = 'Created'

function MilkdownEditorInner ({ value, onChange, focusRequest }) {
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const hostRef = useRef(null)

  const { loading, get } = useEditor((root) => {
    return Editor
      .make()
      .config((ctx) => {
        ctx.set(rootCtx, root)
        ctx.set(defaultValueCtx, value || '')
        // batch markdown serialization: one callback per idle gap instead of
        // one per keystroke
        ctx.set(listenerConfigCtx, { debounce: 200 })
        ctx.get(listenerCtx).markdownUpdated((_ctx, markdown) => {
          onChangeRef.current(markdown)
        })
      })
      .use(commonmark)
      .use(gfm)
      // prosemirror ships no undo on its own: without the history plugin
      // ctrl+z / ctrl+y (ctrl+shift+z) do nothing in the note editor
      .use(history)
      .use(listener)
  }, [])

  useEffect(() => {
    if (!loading && focusRequest) hostRef.current?.querySelector('.ProseMirror')?.focus()
  }, [loading, focusRequest])

  // external value changes (file reloaded, revert) go back into the editor;
  // while the user types, the editor is the origin of the value, so pushing
  // it back would reset the cursor/undo stack — only sync when the editor is
  // not holding focus
  const valueRef = useRef(value)
  useEffect(() => {
    if (loading) return
    const editor = get()
    if (!editor || editor.status !== editorCreated) return
    if (valueRef.current === value) return
    valueRef.current = value
    const host = hostRef.current
    if (host && host.contains(document.activeElement)) return
    editor.action(replaceAll(value || ''))
  }, [value, loading, get])

  // remember what the editor holds, so the external-sync effect can tell an
  // outside change from an echo of the editor's own output
  useEffect(() => {
    if (loading) return
    const editor = get()
    if (!editor || editor.status !== editorCreated) return
    try {
      valueRef.current = editor.action(getMarkdown())
    } catch {
      // editor mid-creation: ignore, the next markdownUpdated will sync
    }
  }, [loading, get])

  return (
    <div className='milkdown-editor-host' ref={hostRef}>
      <Milkdown />
      {loading && <div className='milkdown-editor-loading'>...</div>}
    </div>
  )
}

export default memo(function MilkdownEditor (props) {
  return (
    <MilkdownProvider>
      <MilkdownEditorInner {...props} />
    </MilkdownProvider>
  )
})
