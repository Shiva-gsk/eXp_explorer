'use client'

import { useEffect, useRef, useState } from 'react'
import { isLiveStage, startLive, type LiveRun, type LiveState } from './live'
import { type StageMeta } from './stage-types'

/** Simulation cadence: 20 ticks per second. */
const TICK_MS = 50
const TICK_SEC = TICK_MS / 1000

/**
 * Runs the real-time tick engine for live stages (8, 9, 10, 20).
 * Restarts from a clean state whenever the stage or any experiment control
 * changes — like restarting htop — while traffic-load changes feed straight
 * into the running experiment.
 */
export function useLiveSimulation(
  stage: StageMeta,
  settings: Record<string, string>,
  load: number,
  running: boolean,
): LiveState | null {
  const [snapshot, setSnapshot] = useState<LiveState | null>(null)
  const runRef = useRef<LiveRun | null>(null)
  const snapRef = useRef<LiveState | null>(null)
  // Latest props for the animation loop, so moving the load slider never
  // restarts the experiment or re-subscribes the frame callback.
  const latest = useRef({ settings, load })
  latest.current = { settings, load }

  const live = isLiveStage(stage.id)
  const settingsKey = JSON.stringify(settings)

  // Reset + seed a fresh run when the stage or controls change.
  useEffect(() => {
    if (!isLiveStage(stage.id)) {
      runRef.current = null
      snapRef.current = null
      setSnapshot(null)
      return
    }
    const run = startLive(stage.id, latest.current.settings)
    runRef.current = run
    const fresh = run.snapshot(latest.current.settings, latest.current.load)
    snapRef.current = fresh
    setSnapshot(fresh)
  }, [live, stage.id, settingsKey])

  // Tick loop. The engine state lives in runRef; React only receives snapshots.
  useEffect(() => {
    if (!live || !running) return
    let raf = 0
    let last = performance.now()
    let acc = 0
    let lastPush = 0

    const loop = (now: number) => {
      const elapsed = Math.min(200, now - last)
      last = now
      acc += elapsed

      let steps = 0
      while (acc >= TICK_MS && steps < 4) {
        acc -= TICK_MS
        steps += 1
        const run = runRef.current
        if (run) {
          snapRef.current = run.tick(TICK_SEC, latest.current.load, latest.current.settings)
        }
      }

      if (now - lastPush >= TICK_MS && snapRef.current) {
        lastPush = now
        setSnapshot(snapRef.current)
      }
      raf = requestAnimationFrame(loop)
    }

    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [live, running])

  // Never hand back a snapshot from a different stage during the one render
  // before the reset effect catches up.
  return live && snapshot?.stageId === stage.id ? snapshot : null
}
