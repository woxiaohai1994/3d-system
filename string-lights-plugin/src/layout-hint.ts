import { hasDrops } from './drop-path'
import type { LightLayout } from './layout'
import type { LightSettings } from './schema'

// An empty reference image cannot show the user's intended decoration.
export function emptyLayoutHint(n: LightSettings, layout: LightLayout) {
  if (layout.bulbs.length || n.missingSupports?.length) return
  if (layout.coveredEave && !layout.runs.length)
    return {
      label: '这段已被覆盖',
      en: 'Covered edge',
      message: '这段屋檐已被覆盖，请选择外露的边。',
      blocked: true,
    }
  if (layout.doorwayColumns && layout.doorwayColumns === layout.skippedColumns)
    return {
      label: '门口已留空',
      en: 'Doorway kept clear',
      message: '门口留空后没有可用的灯列。要在这里挂灯，请取消勾选「门口自动留空」。',
    }
  if (layout.floorColumns)
    return {
      label: '下方离地太近',
      en: 'Too close to the floor',
      message: '垂挂空间不足，请调低「最低离地」或改选更高的边。',
    }
  if (layout.roofColumns)
    return {
      label: '下方屋面挡住灯列',
      en: 'Blocked by roof below',
      message: '下方屋面没有留出垂挂空间，请换一条边或增加距边缘的距离。',
    }
  if (n.quickMount === 'wall' && n.boundary?.taut && layout.blockedSpans?.length)
    return {
      label: '当前高度被挡住',
      en: 'Blocked at this height',
      message: '这一高度没有露出的灯位，请尝试自动避让或调整高度。',
    }
  if (n.quickMount === 'rim' && n.boundary?.taut && hasDrops(n) && layout.skippedColumns)
    return {
      label: '下方被挡住',
      en: 'Blocked below',
      message: n.boundary.rim?.open
        ? '灯列下方有遮挡，请改选下方空旷的边。'
        : '灯列下方有遮挡，请沿边移动或换一边。',
    }
  if (n.quickMount === 'rim' && n.boundary?.rim)
    return {
      label: '灯头放不下',
      en: 'No room for the bulbs',
      message: n.boundary.rim.open
        ? '这段外沿放不下灯头，请换小灯或重新选边。'
        : '这段外沿放不下灯头，请沿边移动或换一边。',
    }
  if (n.fixture === 'clip') {
    if (n.quickMount === 'eave')
      return {
        label: '没有可用夹位',
        en: 'No usable clip location',
        message:
          n.clipMount === 'plate'
            ? '这段没有露出的贴板位置，请换一边。'
            : '这段屋檐夹不住，请切换到贴板安装。',
      }
    return {
      label: '没有可用夹位',
      en: 'No usable clip location',
      message: '这段没有可固定夹灯的位置，请改选开口旁或上方的墙面。',
    }
  }
  if (hasDrops(n))
    return {
      label: '没有可垂挂的位置',
      en: 'No room for drops',
      message: '没有可布置的灯列，请检查垂长、跳过的跨段和最低离地。',
    }
  if (n.frameSeat || n.railSeat || n.boundary?.taut)
    return {
      label: '没有露出的灯位',
      en: 'No exposed stations',
      message: '这段没有露出的灯位，请沿边移动或换一边。',
    }
}
