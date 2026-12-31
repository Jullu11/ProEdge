import { useNavigate } from 'react-router-dom'
import { AppShell } from '../components/AppShell'

export function DiagnosticPage() {
  const navigate = useNavigate()

  return (
    <AppShell active="diagnostic">
      <div className="mx-auto flex min-h-[calc(100dvh-4rem)] max-w-2xl flex-col px-5 py-10 md:px-8 md:py-14">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="mb-8 self-start text-sm font-semibold pe-muted hover:text-[var(--pe-heading)]"
        >
          ← Back
        </button>

        <h1 className="onboarding-serif mb-4 text-3xl font-semibold pe-heading md:text-4xl">
          Diagnostic exam
        </h1>
        <p className="mb-8 text-[0.95rem] leading-relaxed pe-muted">
          This mini diagnostic follows the{' '}
          <strong className="font-semibold pe-text">
            full MCAT section order
          </strong>{' '}
          (Chem/Phys → CARS → Bio/Biochem → Psych/Soc) with a couple of
          questions per section — a quick baseline without a full 7+ hour sit.
        </p>

        <section className="rounded-2xl pe-card p-6 shadow-[var(--pe-card-shadow)] backdrop-blur-xl md:p-7">
          <p className="mb-3 text-sm font-semibold pe-text">Before you start</p>
          <ul className="list-inside list-disc space-y-2 text-sm leading-relaxed pe-muted">
            <li>Block a single sitting (or two blocks with a short break).</li>
            <li>Use official timing; no peeking at notes between sections.</li>
            <li>
              Afterward, import your score report PDF on the previous step, or
              enter your total manually in your profile.
            </li>
          </ul>
        </section>

        <div className="mt-10 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={() => navigate('/diagnostic/exam')}
            className="pe-btn pe-btn-primary rounded-full px-8 py-3 text-sm shadow-sm"
          >
            Start full-length diagnostic
          </button>
          <button
            type="button"
            onClick={() => navigate('/study-plan')}
            className="pe-btn pe-btn-secondary rounded-full px-6 py-2.5 text-sm"
          >
            I’ll use my study plan first
          </button>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="pe-btn pe-btn-primary rounded-full px-6 py-2.5 text-sm"
          >
            Done for now
          </button>
        </div>
      </div>
    </AppShell>
  )
}
