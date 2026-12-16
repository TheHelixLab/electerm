import { Slider, InputNumber } from 'antd'
import { ColorPicker } from '../bookmark-form/common/color-picker'
import { parseThemeRadius, maxThemeRadius } from '../../common/theme-defaults'

export default function ThemeEditSlot ({ name, value, disabled, onChange }) {
  // non-colour keys get their own editors instead of the colour picker
  if (name === 'radius') {
    const radius = parseThemeRadius(value)
    function onRadiusChange (v) {
      const n = parseThemeRadius(v)
      onChange(String(n))
    }
    return (
      <div className='theme-edit-slot'>
        <span className='iblock mg1r'>{name}</span>
        <span className='iblock theme-edit-radius'>
          <Slider
            className='theme-edit-radius-slider'
            min={0}
            max={maxThemeRadius}
            step={1}
            value={radius}
            disabled={disabled}
            onChange={onRadiusChange}
          />
          <InputNumber
            size='small'
            min={0}
            max={maxThemeRadius}
            step={1}
            value={radius}
            disabled={disabled}
            onChange={onRadiusChange}
          />
        </span>
      </div>
    )
  }
  return (
    <div className='theme-edit-slot'>
      <ColorPicker
        value={value}
        onChange={onChange}
        isRgba={value.startsWith('rgba')}
        disabled={disabled}
      />
      <div className='theme-color-detail'>
        <div className='elli' title={name}>{name}</div>
        <code className='elli' title={value}>{value}</code>
      </div>
    </div>
  )
}
