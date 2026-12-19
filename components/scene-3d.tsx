'use client'

import { Canvas, useFrame } from '@react-three/fiber'
import { Html, Line, OrbitControls, RoundedBox } from '@react-three/drei'
import { WebGLRenderer, type Mesh, Vector3 } from 'three'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  type EdgeLiveState,
  type EventRow,
  type EventTone,
  type NodeLiveState,
  type StageMeta,
} from '@/lib/stage-types'

const TONE_HEX: Record<EventTone, string> = {
  blue: '#3b82f6',
  green: '#10b981',
  amber: '#f59e0b',
  violet: '#8b5cf6',
  red: '#ef4444',
}

function PacketBead({
  start,
  end,
  color,
  speed,
}: {
  start: [number, number, number]
  end: [number, number, number]
  color: string
  speed: number
}) {
  const ref = useRef<Mesh>(null)
  const vStart = useMemo(() => new Vector3(...start), [start])
  const vEnd = useMemo(() => new Vector3(...end), [end])
  const tRef = useRef(0)

  useFrame((_, delta) => {
    tRef.current = (tRef.current + delta * 0.65 * speed) % 1
    if (ref.current) {
      ref.current.position.lerpVectors(vStart, vEnd, tRef.current)
      ref.current.position.y += Math.sin(tRef.current * Math.PI) * 0.45
    }
  })

  return (
    <mesh ref={ref}>
      <sphereGeometry args={[0.14, 16, 16]} />
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.6} />
    </mesh>
  )
}

function Node3D({
  position,
  label,
  sublabel,
  status,
  active,
  fillRatio,
  dark,
}: {
  position: [number, number, number]
  label: string
  sublabel?: string
  status: NodeLiveState['status']
  active: boolean
  fillRatio?: number
  dark: boolean
}) {
  const accent =
    status === 'error'
      ? '#ef4444'
      : status === 'blocked' || status === 'busy'
        ? '#f59e0b'
        : status === 'healthy'
          ? '#10b981'
          : active
            ? '#3b82f6'
            : dark
              ? '#4b82ed'
              : '#1d4ed8'

  const body = dark ? (active ? '#1a2f59' : '#101f3d') : active ? '#dceaff' : '#f4f8ff'
  const cap = dark ? '#1f3664' : '#c7daf8'

  return (
    <group position={position}>
      <RoundedBox args={[1.65, 0.85, 1.15]} radius={0.1} smoothness={3}>
        <meshStandardMaterial color={body} roughness={0.48} metalness={0.15} />
      </RoundedBox>
      <mesh position={[0, 0.49, 0]}>
        <boxGeometry args={[1.36, 0.14, 0.88]} />
        <meshStandardMaterial color={cap} roughness={0.42} />
      </mesh>
      <mesh position={[0, -0.01, 0.59]}>
        <boxGeometry args={[1.22, 0.12, 0.03]} />
        <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={active ? 0.9 : 0.35} />
      </mesh>
      {fillRatio !== undefined && (
        <group position={[0, 0.72, 0]}>
          <mesh>
            <boxGeometry args={[1.26, 0.16, 0.22]} />
            <meshStandardMaterial color={dark ? '#0a1428' : '#dde6f5'} />
          </mesh>
          <mesh position={[-0.6 + Math.max(0.05, fillRatio) * 0.6, 0, 0.02]}>
            <boxGeometry args={[Math.max(0.1, fillRatio * 1.2), 0.12, 0.23]} />
            <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={0.6} />
          </mesh>
        </group>
      )}
      <Html position={[0, -0.92, 0]} center distanceFactor={10} zIndexRange={[0, 0]}>
        <span className={`node-label-3d ${active ? 'active' : ''}`}>
          {label}
          {sublabel ? ` · ${sublabel}` : ''}
        </span>
      </Html>
    </group>
  )
}

interface Scene3DProps {
  stage: StageMeta
  nodeStates: Record<string, NodeLiveState>
  edgeStates: Record<string, EdgeLiveState>
  activeEvent?: EventRow
  playing: boolean
  speed: number
  dark: boolean
  reducedMotion: boolean
}

export function Scene3D({
  stage,
  nodeStates,
  edgeStates,
  activeEvent,
  playing,
  speed,
  dark,
  reducedMotion,
}: Scene3DProps) {
  const [webglAvailable, setWebglAvailable] = useState(true)

  useEffect(() => {
    try {
      const canvas = document.createElement('canvas')
      const renderer = new WebGLRenderer({ canvas, antialias: true })
      renderer.dispose()
      renderer.forceContextLoss()
      setWebglAvailable(true)
    } catch {
      setWebglAvailable(false)
    }
  }, [])

  if (!webglAvailable) {
    return (
      <div className="webgl-fallback">
        <p>WebGL is unavailable in this browser context. Switch to <strong>DIAGRAM</strong> or <strong>SEQUENCE</strong> for the crisp vector view.</p>
      </div>
    )
  }

  const nodeMap = new Map(stage.nodes.map((n) => [n.id, n]))
  const bg = dark ? '#081226' : '#f4f7fc'

  return (
    <div className="scene3d-wrap" aria-label="Interactive 3D topology scene">
      <Canvas camera={{ position: [0, 3.6, 11.2], fov: 38 }}>
        <color attach="background" args={[bg]} />
        <ambientLight intensity={dark ? 1.1 : 1.5} />
        <directionalLight position={[5, 9, 6]} intensity={dark ? 1.9 : 2.1} />
        <gridHelper
          args={[20, 20, dark ? '#1f3666' : '#cfdbee', dark ? '#102142' : '#e4ebf5']}
          position={[0, -2.1, 0]}
        />

        {stage.edges.map((edge) => {
          const from = nodeMap.get(edge.from)
          const to = nodeMap.get(edge.to)
          if (!from || !to) return null
          const live = edgeStates[edge.id]
          const isEventActive = activeEvent?.activeEdges.includes(edge.id) ?? false
          const color = live?.tone ? TONE_HEX[live.tone] : dark ? '#3e5e99' : '#8da7d4'
          return (
            <group key={edge.id}>
              <Line
                points={[from.pos3d, to.pos3d]}
                color={color}
                lineWidth={isEventActive ? 3.2 : 1.6}
                dashed={edge.dashed || live?.status === 'stalled'}
                dashSize={0.18}
                gapSize={0.12}
              />
              {!reducedMotion &&
                (playing || isEventActive || live?.status === 'flooding') && (
                  <PacketBead
                    start={from.pos3d}
                    end={to.pos3d}
                    color={color}
                    speed={live?.status === 'flooding' ? speed * 1.8 : speed}
                  />
                )}
            </group>
          )
        })}

        {stage.nodes.map((node) => {
          const live = nodeStates[node.id] ?? { status: 'idle' }
          const active = activeEvent?.activeNodes.includes(node.id) ?? false
          return (
            <Node3D
              key={node.id}
              position={node.pos3d}
              label={node.label}
              sublabel={live.badge}
              status={live.status}
              active={active}
              fillRatio={live.fillRatio}
              dark={dark}
            />
          )
        })}

        <OrbitControls enablePan={false} minDistance={7} maxDistance={18} minPolarAngle={0.45} maxPolarAngle={1.5} />
      </Canvas>
    </div>
  )
}
