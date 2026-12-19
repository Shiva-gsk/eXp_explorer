import type { BaseState, LiveEngine, Settings, SnapshotBase } from './types'
import { stage8Engine, type Stage8View } from './stage8'
import { stage9Engine, type Stage9View } from './stage9'
import { stage10Engine, type Stage10View } from './stage10'
import { stage20Engine, type Stage20View } from './stage20'

export type {
  LiveContext,
  LiveGauge,
  LiveLog,
  LiveSeries,
  LiveServer,
  LiveStatus,
  Settings,
} from './types'
export type { Stage8View } from './stage8'
export type { Stage9View } from './stage9'
export type { Stage10View } from './stage10'
export type { Stage20View } from './stage20'

/** Stages driven by the real-time tick engine; the rest use authored traces. */
export const LIVE_STAGE_IDS = [8, 9, 10, 20] as const
export type LiveStageId = (typeof LIVE_STAGE_IDS)[number]

/** Discriminated by `stageId`, so `live.view` narrows in the console. */
export type LiveState =
  | SnapshotBase<8, Stage8View>
  | SnapshotBase<9, Stage9View>
  | SnapshotBase<10, Stage10View>
  | SnapshotBase<20, Stage20View>

export function isLiveStage(id: number): id is LiveStageId {
  return (LIVE_STAGE_IDS as readonly number[]).includes(id)
}

/** One running experiment: a private engine state plus the latest snapshot. */
export interface LiveRun {
  /** Present the current state without advancing the clock. */
  snapshot(settings: Settings, load: number): LiveState
  /** Advance one tick and return the fresh snapshot. */
  tick(dt: number, load: number, settings: Settings): LiveState
}

export function startLive(stageId: LiveStageId, settings: Settings): LiveRun {
  switch (stageId) {
    case 8:
      return startEngine(stage8Engine, settings)
    case 9:
      return startEngine(stage9Engine, settings)
    case 10:
      return startEngine(stage10Engine, settings)
    case 20:
      return startEngine(stage20Engine, settings)
  }
}

function startEngine<S extends BaseState, Snapshot extends LiveState>(
  engine: LiveEngine<S, Snapshot>,
  settings: Settings,
): LiveRun {
  let state = engine.create(settings)
  return {
    snapshot: (nextSettings, load) => engine.present(state, nextSettings, load),
    tick(dt, load, nextSettings) {
      state = engine.step(state, { dt, load, settings: nextSettings })
      return engine.present(state, nextSettings, load)
    },
  }
}
