import { type Locale, translateLabel } from '../../i18n/messages'

import { localizedRoomName } from '../../i18n/room-name'

export function scheduleCellText(locale: Locale, schedule: string, column: string, value: string) {
  if (locale === 'en') return value
  if (schedule === 'rooms' && column === 'name') return localizedRoomName(locale, value)
  if (schedule === 'rooms' && column === 'enclosure')
    return value === 'Open' ? '开放' : translateLabel(locale, value)
  if (schedule !== 'doors' && schedule !== 'windows') return value
  if (column === 'roughOpening' && value === 'VERIFY') return '待核实'
  if (!['type', 'operation', 'hardware'].includes(column)) return value
  return value
    .split(/( \/ |, )/)
    .map((part) => (part === ', ' ? '、' : translateLabel(locale, part)))
    .join('')
}

export function scheduleIssueText(locale: Locale, issue: string) {
  if (locale === 'en') return issue
  return issue
    .replace(
      /^Room (.*) has no room number$/s,
      (_, name: string) => `房间“${localizedRoomName(locale, name)}”缺少编号`,
    )
    .replace(/^Room (.*) is marked enclosed but not proven$/s, '房间“$1”标记为封闭，但尚未确认')
    .replace(/^Duplicate room number (.*) \((\d+) rooms\)$/s, '房间编号 $1 重复（$2 个房间）')
    .replace(/^Duplicate door mark (.*) \((\d+) instances\)$/s, '门编号 $1 重复（$2 扇门）')
    .replace(/^Duplicate window mark (.*) \((\d+) instances\)$/s, '窗编号 $1 重复（$2 扇窗）')
}
