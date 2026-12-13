import { expect, test } from 'bun:test'
import { findTemplate, getAvailableTemplates } from '../components/ai/building-templates'
import { pluginDiagnostic } from './plugin-diagnostics'
import { localizedRoomName } from './room-name'

test('common room designations and numbered rooms follow the display language', () => {
  for (const [source, zh] of Object.entries({
    Garage: '车库',
    Bathroom: '卫生间',
    'Front Yard': '前院',
    'Back Yard': '后院',
    'Kitchen and Dining': '餐厨区',
    'Master Bedroom': '主卧',
    'Living Room': '客厅',
    'Bedroom 2': '卧室 2',
    'Garage Studio': 'Garage Studio',
    '会客室 Studio': '会客室 Studio',
  })) {
    expect(localizedRoomName('zh-CN', source)).toBe(zh)
    expect(localizedRoomName('en', source)).toBe(source)
  }
})

test('all built-in building templates show Chinese names for their rooms', () => {
  for (const { id } of getAvailableTemplates()) {
    for (const floor of findTemplate(id)!.floors) {
      for (const { name } of floor.rooms) expect(localizedRoomName('zh-CN', name)).not.toBe(name)
    }
  }
})

test('plugin diagnostics retain identifiers and unknown third-party details', () => {
  expect(pluginDiagnostic('zh-CN', 'Merge node R-01 into R-02')).toBe('将节点 R-01 合并到 R-02')
  expect(pluginDiagnostic('en', 'Remove edge R-01')).toBe('Remove edge R-01')
  expect(pluginDiagnostic('zh-CN', 'Custom provider detail')).toBe('Custom provider detail')
})
