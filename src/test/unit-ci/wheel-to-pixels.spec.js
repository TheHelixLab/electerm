const { describe, it, before } = require('node:test')
const assert = require('node:assert/strict')

// The renderer uses one helper for both tab strips (main session bar and the
// right-side workspace Tabs). Keep the wheel semantics covered without
// importing any React/antd module into node.
describe('wheelToPixels — src/client/common/wheel-to-pixels.js (ESM)', () => {
  let wheelToPixels
  before(async () => {
    ;({ wheelToPixels } = await import('../../../src/client/common/wheel-to-pixels.js'))
  })

  it('uses the dominant axis, whichever way it points', () => {
    assert.strictEqual(wheelToPixels({ deltaX: 0, deltaY: 120 }), 120)
    assert.strictEqual(wheelToPixels({ deltaX: 0, deltaY: -120 }), -120)
    assert.strictEqual(wheelToPixels({ deltaX: 30, deltaY: 12 }), 30)
    assert.strictEqual(wheelToPixels({ deltaX: -30, deltaY: 12 }), -30)
  })

  it('normalizes line and page deltas', () => {
    assert.strictEqual(wheelToPixels({ deltaX: 0, deltaY: 3, deltaMode: 1 }), 48)
    assert.strictEqual(wheelToPixels({ deltaX: -2, deltaY: 0, deltaMode: 1 }), -32)
    assert.strictEqual(wheelToPixels({ deltaX: 0, deltaY: 1, deltaMode: 2 }, { viewport: 800 }), 800)
  })

  it('makes one discrete notch advance at least one tab', () => {
    assert.strictEqual(wheelToPixels({ deltaX: 0, deltaY: 100 }, { step: 161 }), 161)
    assert.strictEqual(wheelToPixels({ deltaX: 0, deltaY: 240 }, { step: 161 }), 240)
  })

  it('leaves small trackpad deltas proportional', () => {
    assert.strictEqual(wheelToPixels({ deltaX: 12, deltaY: 0 }, { step: 161 }), 12)
    assert.strictEqual(wheelToPixels({ deltaX: 0, deltaY: -7 }, { step: 161 }), -7)
  })

  it('ignores zero and malformed deltas', () => {
    assert.strictEqual(wheelToPixels({ deltaX: 0, deltaY: 0 }), 0)
    assert.strictEqual(wheelToPixels({}), 0)
    assert.strictEqual(wheelToPixels({ deltaX: NaN, deltaY: undefined }), 0)
  })
})
