import { departments, stages } from "../intake/catalog.js";
import { choose, number } from "../intake/guards.js";
import { classifySignal } from "../intake/triage.js";
import { authorityOf, decisionLog, latestHandover, permissions } from "./authority.js";

function visibleHandover(row, actorId) {
  if (!row) return null;
  const revealFrom = actorId === row.from || actorId === row.to;
  return {
    sequence: row.sequence,
    from: row.from,
    to: row.to,
    status: row.status,
    note: row.note,
    sentMinute: row.sentMinute,
    settled: row.settled,
    snapshot: revealFrom ? row.snapshot : { stage: row.snapshot.stage, evidenceCount: row.snapshot.evidenceCount, completed: row.snapshot.completed },
  };
}
function handoverInfo(record, actorId) {
  const latest = latestHandover(record),
    reveal = actorId === latest?.from || actorId === latest?.to || actorId === "oversight";
  return {
    current: authorityOf(record),
    latest: visibleHandover(latest, actorId),
    originDecisions: reveal ? decisionLog(record) : [],
    evidenceUsable: Boolean(latest?.snapshot.evidenceSeal) && latest?.snapshot.evidenceSeal === record.evidenceSeal,
    priorWindowVoid: latest?.status === "settled" && actorId === latest?.from,
  };
}

function summary(record) {
  const fine = record.fine?.amount ?? null,
    rescue = record.rescue?.amount ?? null;
  return {
    id: record.id,
    source: record.source,
    point: record.point,
    observed: record.observed,
    created: record.created,
    reporter: record.reporter,
    summary: record.summary,
    stage: record.stage,
    status: stages[record.stage],
    authority: authorityOf(record),
    handover: latestHandover(record)
      ? {
          status: latestHandover(record).status,
          from: latestHandover(record).from,
          to: latestHandover(record).to,
          at: record.handovers.length,
        }
      : null,
    concerns: classifySignal(record),
    evidenceCount: record.evidence.length,
    evidenceSeal: record.evidenceSeal,
    assessment: record.assessment ? { ...record.assessment } : null,
    investigation: record.investigation ? { ...record.investigation } : null,
    fine: record.fine ? { ...record.fine, receipts: [...record.fine.receipts] } : null,
    rescue: record.rescue ? { ...record.rescue, receipts: [...record.rescue.receipts] } : null,
    remedy: record.remedy ? { ...record.remedy, progress: [...record.remedy.progress] } : null,
    review: record.review ? { ...record.review } : null,
  };
}
export function list(state) {
  return {
    revision: state.revision,
    minute: state.minute,
    cases: Object.values(state.cases)
      .map(summary)
      .sort((a, b) => b.created - a.created || b.id.localeCompare(a.id)),
  };
}
export function detail(state, id, options = {}) {
  const record = choose(state.cases, id, "案卷"),
    actor = typeof options.actor === "string" && Object.hasOwn(departments, options.actor) ? options.actor : null,
    handover = handoverInfo(record, actor);
  return {
    ...summary(record),
    revision: state.revision,
    authority: authorityOf(record),
    handover: { current: handover.current, latest: handover.latest, evidenceUsable: handover.evidenceUsable, priorWindowVoid: handover.priorWindowVoid },
    originDecisions: handover.originDecisions,
    permissions: permissions(record, actor),
    evidence: record.evidence.map(({ body, ...meta }) => meta),
    events: state.events.filter((row) => row.id === id).map((row) => ({
      ...row,
      actorName: departments[row.actor]?.name ?? row.actor,
    })),
  };
}
export function evidencePage(state, id, options) {
  const record = choose(state.cases, id, "案卷"),
    version = number(options.version ?? state.revision, 0, state.revision, "证据版本");
  const after = number(options.after ?? 0, 0, version, "证据起点"),
    size = number(options.size ?? 8, 1, 30, "页长");
  const available = new Set(state.events.filter((event) => event.id === id && event.sequence <= version).flatMap((event) => event.evidenceIds ?? []));
  const rows = record.evidence.filter((row) => available.has(row.id));
  const items = rows.slice(after, after + size).map(({body, ...metadata}) => metadata);
  return {
    id,
    version,
    items,
    next: after + items.length < rows.length ? after + items.length : null,
    total: rows.length,
  };
}
export function attachmentBody(state, id, evidenceId) {
  const record = choose(state.cases, id, "案卷"),
    file = record.evidence.find((row) => row.id === evidenceId);
  return file
    ? {
        id: file.id,
        name: file.name,
        kind: file.kind,
        body: file.body,
        digest: file.digest,
      }
    : null;
}
