'use client'

import { type GuidedStep } from '@/lib/stage-types'

interface StepRailProps {
  steps: GuidedStep[]
  activeStepIndex: number
  visitedSteps: Set<number>
  onSelectStep: (stepIndex: number) => void
}

export function StepRail({
  steps,
  activeStepIndex,
  visitedSteps,
  onSelectStep,
}: StepRailProps) {
  const activeStep = steps[activeStepIndex] ?? steps[0]

  return (
    <div className="step-rail-card" role="navigation" aria-label="Guided steps in this stage">
      <div className="step-rail-head">
        <span className="eyebrow">IN THIS STAGE</span>
        <span className="step-rail-counter">
          Step {activeStepIndex + 1} of {steps.length}
        </span>
      </div>
      <div className="step-rail-track">
        {steps.map((step, index) => {
          const isCurrent = index === activeStepIndex
          const isVisited = visitedSteps.has(index) && !isCurrent
          return (
            <div key={step.id} className="step-rail-node-wrap">
              {index > 0 && (
                <span
                  className={`step-rail-line ${index <= activeStepIndex ? 'done' : ''}`}
                  aria-hidden="true"
                />
              )}
              <button
                type="button"
                className={`step-rail-dot ${isCurrent ? 'current' : ''} ${isVisited ? 'visited' : ''}`}
                onClick={() => onSelectStep(index)}
                aria-current={isCurrent ? 'step' : undefined}
                aria-label={`Step ${index + 1}: ${step.title}`}
                title={step.title}
              >
                {index + 1}
              </button>
              <span className={`step-rail-short ${isCurrent ? 'current' : ''}`}>
                {step.shortLabel}
              </span>
            </div>
          )
        })}
      </div>
      {activeStep && (
        <div className="step-rail-caption">
          <span className={`event-badge ${activeStep.badgeTone}`}>{activeStep.badge}</span>
          <span>{activeStep.title}</span>
        </div>
      )}
    </div>
  )
}
