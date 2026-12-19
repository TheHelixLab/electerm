/**
 * ui theme
 */

import { useEffect, useRef } from 'react'
import eq from 'fast-deep-equal'
import isColorDark from '../../common/is-color-dark'
import { darker } from '../../common/ui-theme-color.mjs'
import { parseThemeRadius } from '../../common/theme-defaults'

const themeDomId = 'theme-css'

// the `radius` theme key expands into the whole radius scale consumed by
// modern-ui.styl (--radius-xs … --radius-xl); themes without the key simply
// keep the :root fallbacks from includes/theme.styl
function buildRadiusScale (val) {
  const n = parseThemeRadius(val)
  const r = v => Math.round(v * 100) / 100
  return `--radius: ${r(n)}px;\n` +
    `--radius-xs: ${r(n / 2)}px;\n` +
    `--radius-sm: ${r(n * 0.75)}px;\n` +
    `--radius-md: ${r(n)}px;\n` +
    `--radius-lg: ${r(n * 1.5)}px;\n` +
    `--radius-xl: ${r(n * 2)}px;`
}

function buildTheme (themeConfig) {
  const keys = Object.keys(themeConfig || {})
  const themeCss = keys.map(key => {
    const val = themeConfig[key]
    if (key === 'primary') {
      const contrast = isColorDark(val) ? '#fff' : '#000'
      return `--${key}-contrast: ${contrast};\n--${key}: ${val};`
    } else if (key === 'main') {
      const darkerMain = darker(val, 0.3)
      const lighterMain = darker(val, -0.3)
      return `--${key}-darker: ${darkerMain};\n--${key}-lighter: ${lighterMain};\n--${key}: ${val};`
    } else if (key === 'radius') {
      return buildRadiusScale(val)
    }
    return `--${key}: ${val};`
  }).join('\n')
  if (themeCss) {
    const css = `:root {\n${themeCss}\n}\n`
    return Promise.resolve(css)
  }
  return Promise.resolve('')
}

export default function UiTheme (props) {
  const { themeConfig } = props

  const prevRef = useRef(null)

  async function applyTheme () {
    const style = document.getElementById(themeDomId)
    const css = await buildTheme(themeConfig)
    style.innerHTML = css
  }

  useEffect(() => {
    applyTheme().then(() => {
      // Release the loading page's inline colors once the stylesheet is ready.
      for (const key of Object.keys(window.et.startupTheme || {})) {
        document.documentElement.style.removeProperty('--' + key)
      }
    })
  }, [])

  useEffect(() => {
    if (prevRef.current && !eq(prevRef.current, themeConfig)) {
      applyTheme()
    }
    prevRef.current = themeConfig
  }, [themeConfig])

  return null
}
