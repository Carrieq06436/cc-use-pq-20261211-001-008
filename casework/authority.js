import { actions, departments } from "../intake/catalog.js";

export const AUTHORITY_ACTIONS = ["investigate", "assess", "fine", "remedy", "collectFine"];
const DECISION_ACTIONS = new Set([...AUTHORITY_ACTIONS, "cost", "collectRescue", "recommend", "verify", "close"]);
export const isLocal = (id) => Boolean(id && departments[id]?.can.includes("assess"));
export const latestHandover = (record) => record.handovers?.at(-1) ?? null;
export const authorityOf = (record) => record.authority ?? "county";
export const nameOf = (id) => departments[id]?.name ?? id;

export function handoverSnapshot(record) {
  const done = [];
  if (record.evidence.length) done.push("取证 " + record.evidence.length + " 项（封印有效）");
  if (record.investigation) done.push("调查登记");
  if (record.assessment) done.push("调查结论：" + record.assessment.outcome);
  if (record.fine) done.push("行政处理：" + record.fine.amount);
  if (record.rescue) done.push("救援核算：" + record.rescue.amount);
  if (record.remedy) done.push("整改要求");
  if (record.remedy?.verified) done.push("整改复查");
  return {
    stage: record.stage,
    evidenceCount: record.evidence.length,
    evidenceSeal: record.evidenceSeal,
    investigation: record.investigation ? { ...record.investigation } : null,
    assessment: record.assessment ? { ...record.assessment } : null,
    fine: record.fine ? { department: record.fine.department, amount: record.fine.amount, status: record.fine.status, minute: record.fine.minute } : null,
    rescue: record.rescue ? { department: record.rescue.department, amount: record.rescue.amount, status: record.rescue.status, minute: record.rescue.minute } : null,
    remedy: record.remedy ? { department: record.remedy.department, requirements: record.remedy.requirements, deadline: record.remedy.deadline } : null,
    completed: done,
  };
}

export function decisionLog(record) {
  const rows = [];
  const push = (action, department, minute, summary, extra = {}) =>
    rows.push({
      action,
      label: actions[action] ?? action,
      department,
      departmentName: nameOf(department),
      minute,
      summary,
      ...extra,
    });
  const i = record.investigation;
  if (i) push("investigate", i.department, i.minute, i.summary);
  const a = record.assessment;
  if (a) push("assess", a.department, a.minute, a.summary, { outcome: a.outcome });
  const f = record.fine;
  if (f) push("fine", f.department, f.minute, f.reference, { amount: f.amount });
  const r = record.rescue;
  if (r) push("cost", r.department, r.minute, r.operationId, { amount: r.amount });
  const m = record.remedy;
  if (m) push("recommend", m.department, m.deadline, m.requirements);
  if (m?.verified) push("verify", m.verified.department, m.verified.minute, m.verified.summary, { passed: m.verified.passed });
  const c = record.review;
  if (c) push("close", c.department, c.minute, c.summary);
  return rows.sort((x, y) => x.minute - y.minute);
}

export function permissions(record, actorId) {
  const actor = isLocal(actorId) ? actorId : null,
    authority = authorityOf(record),
    ho = latestHandover(record),
    holds = actor === authority,
    next = [],
    blocked = [];
  if (ho?.status === "pending" && actor === ho.to) next.push({ action: "settle", label: "确定交割" });
  if (actor && !holds) {
    blocked.push({
      action: "assess",
      label: "确认调查",
      reason:
        ho?.status === "pending" && actor === ho.to
          ? "移交尚未交割，承办权仍在" + nameOf(ho.from) + "；证据移交不等于承办权生效"
          : "承办权在" + nameOf(authority),
    });
  }
  if (holds) {
    if (["signal", "investigating"].includes(record.stage)) next.push({ action: "assess", label: "确认调查" });
    if (record.stage === "signal") next.push({ action: "investigate", label: "启动调查" });
    if (record.stage === "dual" && !record.fine) next.push({ action: "fine", label: "核定行政处理" });
    if (record.stage === "remedy" && record.remedy) next.push({ action: "remedy", label: "登记整改进度" });
    if (record.fine && record.fine.amount - record.fine.receipts.reduce((sum, row) => sum + row.amount, 0) > 0)
      next.push({ action: "collectFine", label: "登记行政处理到账" });
    if ((!ho || ho.status === "settled") && ["signal", "investigating", "dual", "remedy"].includes(record.stage))
      next.push({ action: "transfer", label: "发出移交" });
  }
  return {
    actor,
    actorName: actor ? nameOf(actor) : null,
    authority,
    authorityName: nameOf(authority),
    holdsAuthority: holds,
    next,
    blocked,
  };
}

export function isDecisionAction(action) {
  return DECISION_ACTIONS.has(action);
}
