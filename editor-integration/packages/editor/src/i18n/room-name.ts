import type { Locale } from './messages'

const roomNames = new Map(
  Object.entries({
    'front yard': '前院',
    'back yard': '后院',
    backyard: '后院',
    'side yard': '侧院',
    garage: '车库',
    'kitchen and dining': '餐厨区',
    kitchen: '厨房',
    'dining room': '餐厅',
    'living room': '客厅',
    'master bedroom': '主卧',
    'primary bedroom': '主卧',
    bedroom: '卧室',
    bathroom: '卫生间',
    'guest room': '客房',
    'guest bedroom': '客卧',
    'entrance hall': '门厅',
    kitchenette: '小厨房',
    'meeting room': '会议室',
    'manager office': '经理办公室',
    'open office': '开放办公区',
    pantry: '食品储藏室',
    storage: '储藏室',
    studio: '工作室',
    study: '书房',
    office: '办公室',
    laundry: '洗衣房',
    'laundry room': '洗衣房',
    hallway: '走廊',
    balcony: '阳台',
    patio: '露台',
    room: '房间',
    zone: '区域',
  }),
)

/** Display common room designations. Editing and scene serialization always use the original name. */
export function localizedRoomName(locale: Locale, name: string): string {
  if (locale === 'en') return name
  const parts = /^(.+?)(?: (\d+))?$/.exec(name.trim().toLowerCase())
  const translated = parts && roomNames.get(parts[1]!)
  return translated && parts ? translated + (parts[2] ? ' ' + parts[2] : '') : name
}
