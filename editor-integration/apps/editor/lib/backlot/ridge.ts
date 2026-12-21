import type { Home } from './courtyard'

export const ridge: Home = {
  fixed: {
    ground: ['drive', 'core', 'garage', 'garage-doors', 'annex', 'portico', 'border'],
    top: ['upper', 'roofs', 'garage-roof'],
    views: {
      正面: [[-8.8, 4.7, 39], [-4.6, 3.96, 4], 25],
      车库: [[-15, 3.4, 20], [-9.61, 2.87, 6.62], 15.8],
      门廊: [[-2.53, 3.89, 14], [0, 3, 5.1], 9.6],
      屋面: [[-17.18, 25.9, 25.6], [-4.19, 3, 2.42], 27],
      斜看: [[9.3, 13, 35.5], [-4.34, 3.2, 3.63], 26.4],
      后院: [[5.6, 7.3, -26], [-2.55, 2.52, -6.5], 26],
      户型: [[0, 18, 0.04], [0, 0, 0], 17],
    },
    wash: [
      { a: [-11.29, 6, 0.09 + 4], b: [-5.47, 6, 4.09], normal: [0, 0, 1], count: 12, offset: 0.17 },
      { a: [-5.23, 6.11, 5.01], b: [-1.59, 6.11, 5.01], normal: [0, 0, 1], count: 9, offset: 0.17 },
      { a: [1.64, 4.67, 4.89], b: [5.28, 4.67, 4.89], normal: [0, 0, 1], count: 9, offset: 0.17 },
      { a: [-11.28, 6, -4.09], b: [-1.54, 6, -4.09], normal: [0, 0, -1], count: 19, offset: 0.17 },
      {
        a: [-1.3, 4.69, -4.09],
        b: [5.27, 4.69, -4.09],
        normal: [0, 0, -1],
        count: 14,
        offset: 0.17,
      },
    ],
  },
  plan: 'plan-open',
  hearth: 'hearth-stone',
  attached: 'arbor',
  back: 'back-dining',
  free: 'gazebo-free',
}
