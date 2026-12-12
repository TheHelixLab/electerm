/**
 * Monaco editor wrapper for local plain-text files in the local workspace.
 *
 * Monaco (https://github.com/microsoft/monaco-editor) is the VS Code editor:
 * it gives the plain-text editing surface syntax highlighting, search and a
 * familiar editing model. This component bridges it into the same
 * `value/onChange` contract SimpleEditor uses, so the save flow
 * (ctrl+s, dirty dot, version check) keeps working unchanged.
 *
 * The editor is code-split: monaco pulls in a few megabytes, so this module
 * should only be imported lazily (React.lazy) when a plain-text file tab is
 * actually opened.
 *
 * - workers are bundled locally through Vite's `?worker` import (no CDN, the
 *   desktop app stays fully offline)
 * - the monaco theme is derived from the app ui theme colours (--main,
 *   --text, --primary, ...) and re-applied when the ui theme switches, so the
 *   editor surface matches the panel in both light and dark mode
 * - ctrl+s is NOT intercepted: the keydown bubbles up to the local workspace
 *   container which owns the save flow (monaco's own keybinding for it is
 *   not registered)
 */

import { memo, useEffect, useRef } from 'react'
// the full entry (not editor.api) registers every built-in language — the
// monarch tokenizers that paint the syntax colours — and auto-detects the
// language from the model uri's extension
import * as monaco from 'monaco-editor'
// language workers power the smarter features per language (completions,
// diagnostics, hover). Each one is bundled locally through Vite's `?worker`
// import, so the desktop app stays fully offline.
// note: monaco's package exports map "./*" onto "./esm/vs/*.js", so the
// import specifiers must NOT repeat the esm/vs prefix
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker'
import JsonWorker from 'monaco-editor/language/json/json.worker?worker'
import CssWorker from 'monaco-editor/language/css/css.worker?worker'
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker'
import isColorDark from '../../common/is-color-dark'
import './monaco-editor.styl'

// worker wiring must happen before the first editor instance is created;
// keep a module-level guard so repeated mounts do not rewire it
let workersWired = false

// monaco registers 80+ languages with ~185 extensions, but a number of
// common suffixes have no mapping out of the box even though a close
// tokenizer exists. Alias each one onto the closest registered language id
// so files like .vue/.hpp/.gradle get proper highlighting instead of plain
// text. Extension -> monaco language id (ids verified against the bundled
// languages/definitions registry)
const languageAliases = {
  // python type stubs / gui scripts
  pyi: 'python',
  pyw: 'python',
  // objective-c impls (headers .h are already mapped to c)
  mm: 'objective-c',
  // c/c++ variants: monaco maps .c/.h/.cpp only, its c++ tokenizer is id "c"
  hpp: 'c',
  cc: 'c',
  cxx: 'c',
  hxx: 'c',
  // single-file components: html covers the template/script/style blocks
  vue: 'html',
  svelte: 'html',
  astro: 'html',
  // shell variants (only .sh is mapped by default)
  zsh: 'shell',
  fish: 'shell',
  bash: 'shell',
  ksh: 'shell',
  // json flavours
  jsonc: 'json',
  json5: 'json',
  webmanifest: 'json',
  // config / data formats close enough to an existing language
  toml: 'ini',
  cfg: 'ini',
  conf: 'ini',
  env: 'ini',
  properties: 'ini',
  editorconfig: 'ini',
  // css preprocessors
  sass: 'scss',
  // jvm build scripts read as java-ish (groovy has no bundled tokenizer)
  gradle: 'java',
  // protobuf text format
  prototxt: 'proto'
}

// extension-less files identified by their exact name (Makefile, Dockerfile,
// ...). monaco matches these through the `filenames` field instead of
// extensions. Filename (lowercase) -> monaco language id
const filenameAliases = {
  makefile: 'shell',
  gnumakefile: 'shell',
  cmakelists: 'shell',
  jenkinsfile: 'java',
  '.env': 'ini',
  '.bashrc': 'shell',
  '.zshrc': 'shell',
  '.gitignore': 'ini',
  '.editorconfig': 'ini',
  '.npmrc': 'ini',
  '.gitconfig': 'ini'
}

let aliasesWired = false

function ensureLanguageAliases () {
  if (aliasesWired) return
  aliasesWired = true
  // group by language id so each id is registered once; the registry
  // concatenates extensions/filenames for an id that already exists
  const byLanguage = {}
  Object.entries(languageAliases).forEach(([ext, languageId]) => {
    const def = (byLanguage[languageId] ||= { id: languageId, extensions: [] })
    def.extensions.push('.' + ext)
  })
  Object.entries(filenameAliases).forEach(([name, languageId]) => {
    const def = (byLanguage[languageId] ||= { id: languageId })
    ;(def.filenames ||= []).push(name)
  })
  Object.values(byLanguage).forEach(def => monaco.languages.register(def))
}

function ensureWorkers () {
  if (workersWired) return
  workersWired = true
  // monaco asks for a worker by label; the base editor worker serves every
  // language that has no dedicated one (lua, shell, python, ...) since their
  // syntax highlighting is a pure tokenizer that runs on the main thread
  const workers = {
    typescript: TsWorker,
    javascript: TsWorker,
    json: JsonWorker,
    css: CssWorker,
    scss: CssWorker,
    less: CssWorker,
    html: HtmlWorker
  }
  self.MonacoEnvironment = {
    getWorker (_moduleId, label) {
      const Worker = workers[label] || EditorWorker
      return new Worker()
    }
  }
}

// the app ui theme as monaco colours: the editor surface is painted from the
// same variables the rest of the ui uses (--main, --text, --primary), so the
// editor sits in the panel seamlessly instead of switching to monaco's own
// black/grey. Token colours are a light/dark palette keyed off the ui theme
// `main` colour (same check the antd ConfigProvider uses).
const monacoThemeName = 'electerm'
const uiThemeOf = () => {
  try {
    return window.store.getUiThemeConfig() || {}
  } catch (e) {
    return {}
  }
}

// normalise a css colour from the ui theme into the 6-hex-digit form monaco
// requires (no leading `#`): accepts `#rgb` / `#rrggbb` shorthands, anything
// unparsable falls back to the given default
function toMonacoColor (value, fallback) {
  const raw = String(value || '').trim().replace(/^#/, '')
  if (/^[0-9a-f]{6}$/i.test(raw)) return raw
  if (/^[0-9a-f]{3}$/i.test(raw)) {
    // css shorthand `#rgb` expands to `#rrggbb`
    return raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2]
  }
  return fallback
}

function defineMonacoTheme () {
  const t = uiThemeOf()
  const isDark = isColorDark(t.main || '#141314')
  // monaco insists on exactly 6 hex digits per colour, and `rules[].foreground`
  // must not carry the leading `#`. The app ui theme stores css colours in any
  // css shorthand (`#ddd`, `#08c`, `#141314`), so normalise every value before
  // it reaches monaco; anything unparsable falls back to a sane default
  const bg = toMonacoColor(t.main, '141314')
  const fg = toMonacoColor(t.text, 'dddddd')
  const bright = toMonacoColor(t['text-light'], 'ffffff')
  const dim = toMonacoColor(t['text-dark'], '888888')
  const accent = toMonacoColor(t.primary, '0088cc')
  const surface = toMonacoColor(t['main-light'], '2E3338')
  const border = toMonacoColor(t['main-lighter'], '5b5a5b')
  monaco.editor.defineTheme(monacoThemeName, {
    base: isDark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: dim, fontStyle: 'italic' },
      { token: 'keyword', foreground: accent },
      { token: 'string', foreground: isDark ? 'ce9178' : 'a31515' },
      { token: 'number', foreground: isDark ? 'b5cea8' : '098658' },
      { token: 'type', foreground: isDark ? '4ec9b0' : '267f99' },
      { token: 'tag', foreground: accent },
      { token: 'attribute.name', foreground: isDark ? '9cdcfe' : '795e26' }
    ],
    colors: {
      'editor.background': '#' + bg,
      'editor.foreground': '#' + fg,
      'editorLineNumber.foreground': '#' + dim,
      'editorLineNumber.activeForeground': '#' + bright,
      'editorCursor.foreground': '#' + bright,
      'editor.selectionBackground': isDark ? '#264f78' : '#add6ff',
      'editor.lineHighlightBackground': isDark ? '#1f1f1f' : '#f5f5f5',
      'editorIndentGuide.background1': '#' + surface,
      'editorWidget.background': '#' + surface,
      'editorWidget.border': '#' + border,
      'editorSuggestWidget.background': '#' + surface,
      'editorSuggestWidget.selectedBackground': isDark ? '#264f78' : '#add6ff'
    }
  })
}

function MonacoEditorInner ({ value, onChange, path }) {
  const hostRef = useRef(null)
  const editorRef = useRef(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  // tracks the latest value pushed from outside so the on-change callback can
  // skip echoing it back (the editor is the origin of its own content)
  const valueRef = useRef(value)
  valueRef.current = value

  useEffect(() => {
    ensureWorkers()
    ensureLanguageAliases()
    const host = hostRef.current
    if (!host) return undefined
    defineMonacoTheme()

    const editor = monaco.editor.create(host, {
      value: value || '',
      // derive the language from the file extension so highlighting follows
      // the opened file (js, json, sh, ...) without extra config
      language: undefined,
      model: monaco.editor.createModel(
        value || '',
        undefined,
        monaco.Uri.file(path || 'file.txt')
      ),
      theme: monacoThemeName,
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 13,
      lineNumbers: 'on',
      scrollBeyondLastLine: false,
      wordWrap: 'on',
      renderWhitespace: 'none',
      // keep the context menu (copy/paste/select all) working in electron;
      // monaco does not register ctrl+s by default, so the app-owned save
      // flow (keydown on the local-file-editor container) receives it, and
      // built-in commands like undo/redo (ctrl+z / ctrl+y) keep working
      // through monaco's own keybinding registry
      contextmenu: true
    })
    editor.onDidChangeModelContent(() => {
      const current = editor.getValue()
      if (current === valueRef.current) return
      valueRef.current = current
      onChangeRef.current(current)
    })

    editorRef.current = editor
    return () => {
      editorRef.current = null
      editor.getModel()?.dispose()
      editor.dispose()
    }
    // the editor instance is created once per mount; value/onChange flow
    // through refs, path only matters at creation time
  }, [])

  // external value changes (file reloaded, revert) go back into the editor
  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    if (value === valueRef.current) return
    valueRef.current = value
    editor.setValue(value || '')
  }, [value])

  // follow ui theme switches (light/dark) live: re-derive the theme colours
  // and re-apply them under the same name
  useEffect(() => {
    const apply = () => {
      defineMonacoTheme()
      editorRef.current?.updateOptions({ theme: monacoThemeName })
    }
    // the ui theme css is applied via a <style> tag (ui-theme.jsx); observing
    // it catches every theme switch without subscribing to store internals
    const styleEl = document.getElementById('theme-css')
    const observer = styleEl && typeof window.MutationObserver === 'function'
      ? new window.MutationObserver(apply)
      : null
    observer?.observe(styleEl, { childList: true, characterData: true, subtree: true })
    return () => observer?.disconnect()
  }, [])

  return <div className='monaco-editor-host' ref={hostRef} />
}

export default memo(function MonacoEditor (props) {
  return <MonacoEditorInner {...props} />
})
