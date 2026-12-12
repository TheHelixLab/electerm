import { Slider, InputNumber } from 'antd'
import { ColorPicker } from '../bookmark-form/common/color-picker'
import { parseThemeRadius, maxThemeRadius } from '../../common/theme-defaults'

export default function ThemeEditSlot (props) {
  const {
    name,
    value,
    disabled
  } = props
  function onChange (v) {
    props.onChange(v, name)
  }
  // non-colour keys get their own editors instead of the colour picker
  if (name === 'radius') {
    const radius = parseThemeRadius(value)
    function onRadiusChange (v) {
      const n = parseThemeRadius(v)
      props.onChange(String(n), name)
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
  const pickerProps = {
    value,
    onChange,
    isRgba: value.startsWith('rgba'),
    disabled
  }
  return (
    <div className='theme-edit-slot'>
      <span className='iblock mg1r'>{name}</span>
      <span className='iblock'>
        <ColorPicker
          {...pickerProps}
        />
      </span>
    </div>
  )
}
