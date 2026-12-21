import {
  type FloorPlacedElevationArgs,
  getFloorPlacedElevation as resolveElevation,
  getFloorStackedPosition as resolvePosition,
} from './floor-placed-support'
import { spatialGridManager } from './spatial-grid-manager'

export * from './floor-placed-support'

// Only the live editor should pull in the runtime spatial index. Detached
// scenes and schema initialization use the same solver with snapshot queries.
function liveQueries(args: FloorPlacedElevationArgs) {
  return { ...args, slabQueries: args.slabQueries ?? spatialGridManager }
}

export function getFloorPlacedElevation(args: FloorPlacedElevationArgs) {
  return resolveElevation(liveQueries(args))
}

export function getFloorStackedPosition(args: FloorPlacedElevationArgs) {
  return resolvePosition(liveQueries(args))
}
