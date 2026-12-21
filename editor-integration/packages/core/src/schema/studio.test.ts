import { expect, test } from 'bun:test'
import { SiteNode } from './nodes/site'
import { StudioDocument } from './studio'

const point = { x: 2, y: 1.6, z: 5, t: 0, ax: -1 / 6, ay: 0 }
const track = { name: '甲', id: 'a', duration: 1, frames: [point, { ...point, t: 1, z: 6 }] }
const take = {
  actors: [track],
  prop: { ...track, id: 'gift' },
  plant: { ...track, id: 'pot' },
  holder: '',
}
const cam = { a: 0, b: 1, keys: [point], look: 'a', follow: 'a' }
const shot = { ...cam, take: 'take1', id: 'shotA' }
const doc = {
  ...take,
  version: 1,
  duration: 1,
  rigs: [{ id: 'rigA', cam }],
  takes: { take1: take },
  shots: [shot, { ...shot, id: 'shotB' }],
  clips: [{ a: 0, b: 0.5, shot }],
}

test('one performance supports distinct lenses and a cut keeps its own framing after reload', () => {
  const site = SiteNode.parse({ studio: JSON.parse(JSON.stringify(doc)) })
  const studio = site.studio!
  studio.shots[0]!.keys[0]!.ax = 1 / 6
  expect(studio.clips[0]!.shot.keys[0]!.ax).toBe(-1 / 6)
  expect(studio.rigs[0]!.cam.keys[0]!.ax).toBe(-1 / 6)
  expect(studio.shots[1]!.keys[0]!.ax).toBe(-1 / 6)
  expect(Object.keys(studio.takes)).toEqual(['take1'])
  expect(StudioDocument.parse(studio)).toEqual(studio)
})
test('a clip still needs its performance after the library entry is removed', () => {
  const onlyCut = { ...doc, shots: [] }
  expect(StudioDocument.safeParse(onlyCut).success).toBe(true)
  expect(StudioDocument.safeParse({ ...onlyCut, takes: {} }).success).toBe(false)
})
test('loading the site leaves prior document data intact and never creates a second timeline', () => {
  const animation = { version: 1, tracks: [{ id: 'prior' }] }
  const site = SiteNode.parse({ animation })
  expect(site.animation).toEqual(animation)
  expect(site.studio).toBeUndefined()
  expect(site.metadata).toEqual({})
})
