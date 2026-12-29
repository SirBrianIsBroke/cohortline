import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type {
  EvaluationResult,
  ExperimentReport,
  FeatureFlag,
  Overview,
  VariantMetrics,
} from '../core/types.js';

interface AppProps {
  initialOverview: Overview;
}

function percent(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`;
}

function basisPoints(value: number): string {
  return `${(value / 100).toFixed(value % 100 === 0 ? 0 : 1)}%`;
}

function signedPercent(value: number, digits = 1): string {
  return `${value >= 0 ? '+' : ''}${(value * 100).toFixed(digits)}%`;
}

function shortTime(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

function VariantPanel({
  metrics,
  label,
  treatment,
}: {
  metrics: VariantMetrics;
  label: string;
  treatment?: boolean;
}) {
  return (
    <article className={`variant-panel ${treatment ? 'variant-panel--treatment' : ''}`}>
      <div className="variant-panel__head">
        <div><span>{label}</span><strong>{metrics.variant}</strong></div>
        <b>{metrics.assigned.toLocaleString()} subjects</b>
      </div>
      <div className="variant-panel__rate">
        <strong>{percent(metrics.conversionRate)}</strong>
        <span>ACTIVATION RATE</span>
      </div>
      <div className="interval" aria-label={`${label} confidence interval`}>
        <i style={{ left: percent(metrics.conversionInterval.low), width: percent(metrics.conversionInterval.high - metrics.conversionInterval.low) }} />
        <b style={{ left: percent(metrics.conversionRate) }} />
      </div>
      <dl>
        <div><dt>95% interval</dt><dd>{percent(metrics.conversionInterval.low)}–{percent(metrics.conversionInterval.high)}</dd></div>
        <div><dt>error rate</dt><dd>{percent(metrics.errorRate, 2)}</dd></div>
        <div><dt>avg latency</dt><dd>{Math.round(metrics.averageLatencyMs)}ms</dd></div>
      </dl>
    </article>
  );
}

function FlagCard({ flag }: { flag: FeatureFlag }) {
  return (
    <article className="flag-card">
      <div className="flag-card__head">
        <span>{flag.environment} / v{flag.version}</span>
        <i className={flag.status}>{flag.status}</i>
      </div>
      <h3>{flag.name}</h3>
      <code>{flag.key}</code>
      <p>{flag.description}</p>
      <div className="rollout-meter">
        <i style={{ width: basisPoints(flag.rolloutBps) }} />
      </div>
      <div className="flag-card__foot">
        <span>{basisPoints(flag.rolloutBps)} audience</span>
        <span>{flag.rules.length} targeting rules</span>
      </div>
    </article>
  );
}

function stageClass(stage: number, report: ExperimentReport): string {
  if (stage < report.experiment.currentRolloutBps) return 'complete';
  if (stage === report.experiment.currentRolloutBps) return 'current';
  return 'future';
}

export function App({ initialOverview }: AppProps) {
  const [overview, setOverview] = useState(initialOverview);
  const [identityKey, setIdentityKey] = useState('brian@queens');
  const [plan, setPlan] = useState('pro');
  const [region, setRegion] = useState('eu-central');
  const [evaluation, setEvaluation] = useState<EvaluationResult | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const [ramping, setRamping] = useState(false);
  const [notice, setNotice] = useState('');
  const report = overview.report;
  const experimentFlag = overview.flags.find((flag) => flag.id === report.experiment.flagId)!;
  const evaluatorFlag = overview.flags.find((flag) => flag.key === 'ai-briefing-card')!;
  const stages = [500, 2_500, 5_000, 10_000];

  useEffect(() => {
    const source = new EventSource('/api/stream');
    const refresh = () => {
      fetch('/api/overview')
        .then((response) => response.json())
        .then((next: Overview) => setOverview(next))
        .catch(() => undefined);
    };
    source.addEventListener('flag.updated', refresh);
    return () => source.close();
  }, []);

  const differencePosition = useMemo(() => {
    const bounded = Math.max(-0.05, Math.min(0.05, report.absoluteLift));
    return 50 + (bounded / 0.05) * 45;
  }, [report.absoluteLift]);

  async function evaluateIdentity(event: FormEvent) {
    event.preventDefault();
    setEvaluating(true);
    setNotice('');
    try {
      const response = await fetch('/api/evaluate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          flagKey: evaluatorFlag.key,
          identity: { key: identityKey, attributes: { plan, region } },
        }),
      });
      if (!response.ok) throw new Error('Evaluation failed.');
      setEvaluation(await response.json() as EvaluationResult);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setEvaluating(false);
    }
  }

  async function applyRamp() {
    if (overview.gate.decision !== 'advance') return;
    setRamping(true);
    setNotice('');
    try {
      const response = await fetch(`/api/flags/${experimentFlag.key}/rollout`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify({ rolloutBps: overview.gate.nextRolloutBps, expectedVersion: experimentFlag.version }),
      });
      if (response.status === 409) throw new Error('This flag changed. Refresh before applying a rollout.');
      if (!response.ok) throw new Error('Rollout update failed.');
      const nextOverview = await fetch('/api/overview').then((result) => result.json() as Promise<Overview>);
      setOverview(nextOverview);
      setNotice(`Flag version ${nextOverview.flags.find((flag) => flag.key === experimentFlag.key)?.version} is now live.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setRamping(false);
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a href="#top" className="wordmark">COHORTLINE <span>/06</span></a>
        <div className="topbar__center">PROGRESSIVE DELIVERY CONTROL PLANE</div>
        <div className="stream-state"><i /> CONFIG STREAM LIVE</div>
      </header>

      <main id="top">
        <section className="hero section-width">
          <div className="hero__meta">
            <span>PRODUCTION / {overview.project.toUpperCase()}</span>
            <span>{overview.traffic.assignments.toLocaleString()} STICKY ASSIGNMENTS</span>
          </div>
          <div className="hero__grid">
            <div>
              <span className="kicker">EXPERIMENT DECISION</span>
              <h1>Roll out to evidence.<br />Not optimism.</h1>
              <p>
                Cohortline keeps assignment deterministic, exposure honest, and rollout
                decisions tied to statistical and operational guardrails.
              </p>
            </div>
            <article className={`decision-card decision-card--${report.verdict.toLowerCase()}`}>
              <span>RECOMMENDATION</span>
              <strong>{report.verdict}</strong>
              <small>{overview.gate.reason}</small>
              <div className="decision-card__signal"><i /><i /><i /><i /></div>
            </article>
          </div>
        </section>

        <section className="metric-strip section-width" aria-label="Experiment signals">
          <article><span>RELATIVE LIFT</span><strong>{signedPercent(report.relativeLift)}</strong><small>PRIMARY METRIC</small></article>
          <article><span>SIGNIFICANCE</span><strong>p={report.pValue.toFixed(3)}</strong><small>TWO PROPORTION TEST</small></article>
          <article><span>SAMPLE RATIO</span><strong>p={report.sampleRatioPValue.toFixed(3)}</strong><small>NO MISMATCH</small></article>
          <article><span>LIVE AUDIENCE</span><strong>{basisPoints(report.experiment.currentRolloutBps)}</strong><small>STICKY COHORT</small></article>
        </section>

        <section className="section-shell experiment-section">
          <div className="section-heading">
            <div><span>01 / EXPERIMENT EVIDENCE</span><h2>{report.experiment.name}</h2></div>
            <p>{report.experiment.hypothesis}</p>
          </div>
          <div className="variant-grid">
            <VariantPanel metrics={report.control} label="CONTROL" />
            <div className="lift-axis">
              <span>−5 pts</span><i /><b style={{ left: `${differencePosition}%` }}>{signedPercent(report.absoluteLift)}</b><i /><span>+5 pts</span>
            </div>
            <VariantPanel metrics={report.treatment} label="TREATMENT" treatment />
          </div>
        </section>

        <section className="section-shell guardrail-section">
          <div className="section-heading">
            <div><span>02 / RELEASE GUARDRAILS</span><h2>The winner still has to behave.</h2></div>
            <p>PRIMARY LIFT IS NOT<br />A SAFETY EXEMPTION</p>
          </div>
          <div className="guardrail-grid">
            {report.guardrails.map((guardrail, index) => (
              <article className={guardrail.status} key={guardrail.id}>
                <span>{String(index + 1).padStart(2, '0')}</span>
                <div><strong>{guardrail.label}</strong><small>{guardrail.threshold}</small></div>
                <b>{guardrail.observed}</b>
                <i>{guardrail.status}</i>
              </article>
            ))}
          </div>
        </section>

        <section className="section-shell rollout-section">
          <div className="rollout-copy">
            <span>03 / PROGRESSIVE DELIVERY</span>
            <h2>Move one controlled boundary at a time.</h2>
            <p>{overview.gate.reason}</p>
            <button
              className="primary-action"
              disabled={overview.gate.decision !== 'advance' || ramping}
              onClick={applyRamp}
              type="button"
            >
              {ramping ? 'APPLYING…' : `ADVANCE TO ${basisPoints(overview.gate.nextRolloutBps)}`} <span>↗</span>
            </button>
            {notice && <small className="notice">{notice}</small>}
          </div>
          <div className="stage-line" aria-label="Rollout stages">
            {stages.map((stage) => (
              <article className={stageClass(stage, report)} key={stage}>
                <i />
                <span>{basisPoints(stage)}</span>
                <small>{stage === report.experiment.currentRolloutBps ? 'CURRENT' : stage < report.experiment.currentRolloutBps ? 'CLEARED' : 'PENDING'}</small>
              </article>
            ))}
          </div>
        </section>

        <section className="section-shell evaluator-section">
          <div className="section-heading">
            <div><span>04 / ASSIGNMENT LAB</span><h2>Trace one identity through the rules.</h2></div>
            <p>THE SAME IDENTITY<br />RETURNS THE SAME BUCKET</p>
          </div>
          <div className="evaluator-grid">
            <form onSubmit={evaluateIdentity}>
              <label>
                <span>IDENTITY KEY</span>
                <input value={identityKey} onChange={(event) => setIdentityKey(event.target.value)} required />
              </label>
              <div className="form-row">
                <label>
                  <span>PLAN</span>
                  <select value={plan} onChange={(event) => setPlan(event.target.value)}>
                    <option value="free">free</option>
                    <option value="pro">pro</option>
                    <option value="enterprise">enterprise</option>
                  </select>
                </label>
                <label>
                  <span>REGION</span>
                  <select value={region} onChange={(event) => setRegion(event.target.value)}>
                    <option value="us-east">us-east</option>
                    <option value="us-west">us-west</option>
                    <option value="eu-central">eu-central</option>
                    <option value="ap-south">ap-south</option>
                  </select>
                </label>
              </div>
              <button className="evaluate-button" disabled={evaluating} type="submit">
                {evaluating ? 'EVALUATING…' : 'EVALUATE IDENTITY'} <span>→</span>
              </button>
              <small>Evaluating <code>{evaluatorFlag.key}</code> at v{evaluatorFlag.version}</small>
            </form>
            <article className={`evaluation-result ${evaluation ? 'has-result' : ''}`}>
              {!evaluation ? (
                <div className="empty-result"><span>NO TRACE YET</span><p>Run an identity to inspect rule order, rollout membership, and the final variant.</p></div>
              ) : (
                <>
                  <div className="result-head"><span>ASSIGNED VARIANT</span><b>{evaluation.reason.replaceAll('_', ' ')}</b></div>
                  <strong>{evaluation.variantKey}</strong>
                  <dl>
                    <div><dt>rollout bucket</dt><dd>{evaluation.rolloutBucket.toString().padStart(4, '0')}</dd></div>
                    <div><dt>variant bucket</dt><dd>{evaluation.variantBucket?.toString().padStart(4, '0') ?? 'RULE'}</dd></div>
                    <div><dt>flag version</dt><dd>v{evaluation.flagVersion}</dd></div>
                  </dl>
                  <ol>
                    {evaluation.trace.map((step, index) => (
                      <li className={step.status} key={`${step.label}-${index}`}>
                        <i>{String(index + 1).padStart(2, '0')}</i>
                        <div><strong>{step.label}</strong><span>{step.detail}</span></div>
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </article>
          </div>
        </section>

        <section className="section-shell inventory-section">
          <div className="section-heading">
            <div><span>05 / FLAG INVENTORY</span><h2>Every switch carries context.</h2></div>
            <p>VERSIONED CONFIG<br />AUDITABLE CHANGE</p>
          </div>
          <div className="flag-grid">
            {overview.flags.map((flag) => <FlagCard flag={flag} key={flag.id} />)}
          </div>
          <div className="audit-log">
            <div className="audit-log__head"><span>RECENT CONTROL PLANE ACTIVITY</span><span>{overview.audit.length} RECORDS</span></div>
            {overview.audit.slice(0, 6).map((entry) => (
              <article key={entry.id}>
                <span>{shortTime(entry.createdAt)}</span>
                <strong>{entry.action}</strong>
                <code>{entry.actor}</code>
                <small>{JSON.stringify(entry.detail)}</small>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer>
        <span>COHORTLINE / PROGRESSIVE DELIVERY / AUG 2026</span>
        <span>REACT · TYPESCRIPT · FASTIFY · SQLITE · SSE · STATISTICAL GUARDRAILS</span>
      </footer>
    </div>
  );
}
