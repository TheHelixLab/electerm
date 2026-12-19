import React, { lazy, Suspense, useState, useEffect, useMemo, useRef } from 'react'
import { Input, Button, Flex, Popover, Spin } from 'antd'
import {
  ArrowUpOutlined,
  ArrowDownOutlined,
  SearchOutlined,
  CopyOutlined,
  UnorderedListOutlined
} from '@ant-design/icons'
import { copy } from '../../common/clipboard'
import { escapeRegExp } from 'lodash-es'
import './simple-editor.styl'

const e = window.translate

// the WYSIWYG markdown editor is code-split: it pulls in milkdown (which
// bundles prosemirror and a small vue runtime via @milkdown/components), so
// the chunk should only load when a markdown note is actually opened
const MilkdownEditor = lazy(() => import('./milkdown-editor'))

// the monaco surface for local plain-text files is code-split: monaco pulls
// in a few megabytes, so the chunk only loads when a local file tab opens
const MonacoEditor = lazy(() => import('./monaco-editor'))

const markdownExtRe = /\.(md|markdown|mdown|mkdn|mkd)$/i

/**
 * whether a file path is a markdown file, in which case the editor renders
 * the milkdown WYSIWYG surface instead of the plain textarea
 */
export function isMarkdownFile (path) {
  return markdownExtRe.test(path || '')
}

export default function SimpleEditor (props) {
  const [searchKeyword, setSearchKeyword] = useState('')
  const [occurrences, setOccurrences] = useState([])
  const [currentMatch, setCurrentMatch] = useState(-1)
  const [isNavigating, setIsNavigating] = useState(false)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const editorRef = useRef(null)
  const markdownPaneRef = useRef(null)
  const markdown = isMarkdownFile(props.path)

  // document outline for the milkdown surface: heading lines of the markdown
  // source, with the character offset kept as a stable react key
  const outline = useMemo(() => {
    if (!markdown) return []
    const items = []
    let offset = 0
    for (const line of (props.value || '').split('\n')) {
      const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
      if (match) items.push({ level: match[1].length, text: match[2], offset })
      offset += line.length + 1
    }
    return items
  }, [markdown, props.value])

  // When currentMatch changes, highlight the match in textarea
  useEffect(() => {
    // Only process navigation when explicitly triggered (not when text changes)
    if (!isNavigating) {
      return
    }

    if (currentMatch >= 0 && occurrences.length > 0) {
      const match = occurrences[currentMatch]
      if (editorRef.current) {
        const textarea = editorRef.current.resizableTextArea.textArea

        // Set selection range to select the matched text
        textarea.setSelectionRange(match.start, match.end)

        // Focus the textarea when explicitly navigating to show highlight
        textarea.focus()

        // Scroll to the selection position
        // Use setTimeout to ensure the selection is rendered before scrolling
        setTimeout(() => {
          const textBeforeSelection = props.value.substring(0, match.start)
          const lineBreaks = textBeforeSelection.split('\n').length - 1

          // Estimate the scroll position
          const lineHeight = parseInt(window.getComputedStyle(textarea).lineHeight) || 20
          const scrollPosition = lineHeight * lineBreaks

          // Scroll to center the match, but ensure we can scroll to the bottom
          const targetScroll = scrollPosition - textarea.clientHeight / 2
          const maxScroll = textarea.scrollHeight - textarea.clientHeight

          textarea.scrollTop = Math.max(0, Math.min(targetScroll, maxScroll))
        }, 0)
      }
    }
    // Reset navigating flag after using it
    setIsNavigating(false)
  }, [currentMatch, occurrences])

  // Auto-search when keyword changes (but not when text is being edited)
  useEffect(() => {
    findMatches()
  }, [searchKeyword])

  // Update matches when text changes, but don't change currentMatch position
  useEffect(() => {
    updateMatchesOnly()
  }, [props.value])

  // Copy the editor content to clipboard
  const copyEditorContent = () => {
    copy(props.value || '')
  }

  // Find all matches of the search keyword in text
  const findMatches = () => {
    if (!searchKeyword) {
      setOccurrences([])
      setCurrentMatch(-1)
      return
    }

    const matches = []
    const text = props.value || ''
    const escapedKeyword = escapeRegExp(searchKeyword)
    const regex = new RegExp(escapedKeyword, 'gi')
    let match

    while ((match = regex.exec(text)) !== null) {
      matches.push({
        start: match.index,
        end: match.index + searchKeyword.length
      })
    }
    setOccurrences(matches)
    setCurrentMatch(matches.length ? 0 : -1)
  }

  // Update matches only (without changing currentMatch position)
  const updateMatchesOnly = () => {
    if (!searchKeyword) {
      setOccurrences([])
      return
    }

    const matches = []
    const text = props.value || ''
    const escapedKeyword = escapeRegExp(searchKeyword)
    const regex = new RegExp(escapedKeyword, 'gi')
    let match

    while ((match = regex.exec(text)) !== null) {
      matches.push({
        start: match.index,
        end: match.index + searchKeyword.length
      })
    }
    setOccurrences(matches)
  }

  // Handle search action when user presses enter or clicks the search button
  const handleSearch = (e) => {
    if (e && e.stopPropagation) {
      e.stopPropagation()
      e.preventDefault()
    }
    findMatches()
    goToNextMatch()
  }

  function handleChange (e) {
    setSearchKeyword(e.target.value)
  }

  // Navigate to next match
  const goToNextMatch = () => {
    setIsNavigating(true)
    if (currentMatch < occurrences.length - 1) {
      setCurrentMatch(currentMatch + 1)
    } else {
      setCurrentMatch(0) // Loop back to first match
    }
  }

  // Navigate to previous match
  const goToPrevMatch = () => {
    setIsNavigating(true)
    if (currentMatch > 0) {
      setCurrentMatch(currentMatch - 1)
    } else {
      setCurrentMatch(occurrences.length - 1) // Loop to last match
    }
  }

  // Render navigation buttons for search results
  const renderNavigationButtons = () => {
    if (occurrences.length === 0) {
      return null
    }
    return (
      <>
        <Button onClick={goToPrevMatch}>
          <ArrowUpOutlined />
        </Button>
        <Button onClick={goToNextMatch}>
          <ArrowDownOutlined />
        </Button>
      </>
    )
  }

  // Render search results counter
  const renderSearchCounter = () => {
    return occurrences.length
      ? `${currentMatch + 1}/${occurrences.length}`
      : '0/0'
  }

  function renderAfter () {
    return (
      <>
        <b className='pd1x'>{renderSearchCounter()}</b>
        {renderNavigationButtons()}
      </>
    )
  }

  // outline click: scroll the milkdown surface to the rendered heading the
  // item stands for (index-aligned with the source order)
  const goToOutlineItem = (item) => {
    setOutlineOpen(false)
    const headings = markdownPaneRef.current?.querySelectorAll('.milkdown-editor-host h1,.milkdown-editor-host h2,.milkdown-editor-host h3,.milkdown-editor-host h4,.milkdown-editor-host h5,.milkdown-editor-host h6')
    headings?.[outline.indexOf(item)]?.scrollIntoView({ block: 'start' })
  }

  const renderOutline = () => (
    <Popover
      open={outlineOpen}
      onOpenChange={setOutlineOpen}
      trigger={['click']}
      placement='bottomRight'
      // keep the panel inside the window: a long heading near the right edge
      // would otherwise be clipped by the viewport
      autoAdjustOverflow
      content={
        <div className='simple-editor-outline'>
          {outline.length
            ? outline.map(item => (
              <button
                type='button'
                key={item.offset}
                className={'simple-editor-outline-item simple-editor-outline-h' + item.level}
                title={item.text}
                onClick={() => goToOutlineItem(item)}
              >
                {item.text}
              </button>
            ))
            : <span className='simple-editor-outline-empty'>{e('No headings', '暂无标题')}</span>}
        </div>
      }
    >
      <Button size='small' disabled={!outline.length} title={e('Outline', '大纲')}>
        <UnorderedListOutlined />
      </Button>
    </Popover>
  )

  // markdown: the milkdown WYSIWYG surface replaces the textarea/preview tab
  // pair. The textarea search (setSelectionRange based) has no equivalent on
  // a rich surface, so only the caller's extra actions (save), outline and
  // copy stay in the toolbar
  if (markdown) {
    return (
      <div className='simple-editor simple-editor-markdown' ref={markdownPaneRef}>
        <Flex className='mg1b' justify='flex-end' gap={4}>
          {props.toolbarExtra}
          {renderOutline()}
          <Button
            size='small'
            onClick={copyEditorContent}
          >
            <CopyOutlined />
          </Button>
        </Flex>
        <div className='simple-editor-milkdown'>
          <Suspense fallback={<div className='simple-editor-loading'><Spin /></div>}>
            <MilkdownEditor focusRequest={props.focusRequest} value={props.value} onChange={props.onChange} />
          </Suspense>
        </div>
      </div>
    )
  }

  const editPane = (
    <div className='simple-editor-edit'>
      <Flex className='simple-editor-search mg1b' justify='space-between'>
        <Input.Search
          value={searchKeyword}
          onChange={handleChange}
          placeholder='Search in text...'
          allowClear
          enterButton={<SearchOutlined />}
          onSearch={handleSearch}
          onPressEnter={handleSearch}
          suffix={renderAfter()}
          style={{ width: 'auto' }}
        />
        <Button
          onClick={copyEditorContent}
          className='mg3l'
        >
          <CopyOutlined />
        </Button>
      </Flex>
      <Input.TextArea
        ref={editorRef}
        className='simple-editor-input'
        value={props.value}
        onChange={props.onChange}
      />
    </div>
  )

  // plain text: search, copy and the textarea, nothing to preview. When the
  // caller opts in (local workspace file tabs), the editing surface upgrades
  // to monaco (vs code editor) — same value/onChange contract
  const useMonaco = !!props.monaco
  return (
    <div className={'simple-editor simple-editor-plain' + (useMonaco ? ' simple-editor-monaco' : '')}>
      {useMonaco
        ? (
          <>
            {/* monaco still needs the caller's actions (save) — the markdown
                branch renders its own toolbar, plain text did not, leaving no
                visible way to save an edited local file */}
            <Flex className='mg1b' justify='flex-end' gap={4}>
              {props.toolbarExtra}
              <Button size='small' onClick={copyEditorContent}>
                <CopyOutlined />
              </Button>
            </Flex>
            <Suspense fallback={<div className='simple-editor-loading'><Spin /></div>}>
              <MonacoEditor
                path={props.path}
                defaultValue={props.value}
                onChange={props.onChange}
                focusRequest={props.focusRequest}
              />
            </Suspense>
          </>
          )
        : <div className='simple-editor-edit'>{editPane}</div>}
    </div>
  )
}
