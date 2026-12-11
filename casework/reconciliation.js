import { departments, stages } from "../intake/catalog.js";
import { integrity } from "./integrity.js";
import { totals } from "./financial.js";
import { authorityOf, decisionLog, latestHandover, nameOf } from "./authority.js";

function casesByStage(state) {
  const counts = Object.fromEntries(Object.keys(stages).map((stage) => [stage, 0]));
  for (const record of Object.values(state.cases)) counts[record.stage] = (counts[record.stage] ?? 0) + 1;
  return counts;
}
function accountability(state) {
  const rows = [];
  for (const record of Object.values(state.cases)) {
    if (record.assessment?.outcome !== "substantiated") continue;
    rows.push({
      id: record.id,
      point: record.point,
      stage: record.stage,
      fine: {
        assessed: record.fine?.amount ?? null,
        received: record.fine?.receipts.reduce((sum, row) => sum + row.amount, 0) ?? 0,
      },
      rescue: {
        assessed: record.rescue?.amount ?? null,
        received: record.rescue?.receipts.reduce((sum, row) => sum + row.amount, 0) ?? 0,
      },
      remedy: {
        required: Boolean(record.remedy),
        verified: record.remedy?.verified?.passed ?? null,
      },
      missing: [...(!record.fine ? ["行政处理"] : []), ...(!record.rescue ? ["救援费用"] : []), ...(!record.remedy ? ["整改要求"] : []), ...(record.remedy && !record.remedy.verified?.passed ? ["整改复查"] : [])],
    });
  }
  return rows;
}
function handovers(state) {
  const rows = [];
  for (const record of Object.values(state.cases)) {
    const ho = latestHandover(record);
    if (!ho) continue;
    rows.push({
      id: record.id,
      point: record.point,
      stage: record.stage,
      status: ho.status,
      statusLabel: ho.status === "settled" ? "已交割" : "待接收",
      from: ho.from,
      fromName: nameOf(ho.from),
      to: ho.to,
      toName: nameOf(ho.to),
      sentMinute: ho.sentMinute,
      settledMinute: ho.settled?.minute ?? null,
      settledByName: ho.settled?.department ?? null,
      current: authorityOf(record),
      currentName: nameOf(authorityOf(record)),
      evidenceUsable: ho.snapshot.evidenceSeal === record.evidenceSeal,
      takeover: ho.status === "settled" ? "已接手" : "没人接手",
    });
  }
  return rows.sort((a, b) => b.sentMinute - a.sentMinute || b.id.localeCompare(a.id));
}
function decisions(state) {
  return Object.values(state.cases)
    .filter((record) => record.handovers?.length || record.assessment || record.fine || record.rescue)
    .map((record) => ({
      id: record.id,
      point: record.point,
      stage: record.stage,
      authority: authorityOf(record),
      authorityName: nameOf(authorityOf(record)),
      decisions: decisionLog(record),
      handover: latestHandover(record)
        ? {
            from: nameOf(latestHandover(record).from),
            to: nameOf(latestHandover(record).to),
            status: latestHandover(record).status,
          }
        : null,
    }))
    .sort((a, b) => b.id.localeCompare(a.id));
}
function workload(state) {
  const pending = Object.fromEntries(Object.keys(departments).map((id) => [id, 0]));
  for (const record of Object.values(state.cases)) {
    if (record.stage === "signal") pending.ranger++;
    if (["signal", "investigating"].includes(record.stage)) pending.county++;
    if (record.stage === "dual" && !record.rescue) pending.rescue++;
    if (["remedy", "review"].includes(record.stage)) pending.oversight++;
  }
  return Object.entries(pending).map(([id, count]) => ({
    id,
    name: departments[id].name,
    count,
  }));
}
export function reconcile(state) {
  const money = totals(Object.values(state.cases)),
    audit = integrity(state),
    stagesCount = casesByStage(state);
  const sum = Object.values(stagesCount).reduce((a, b) => a + b, 0);
  const mismatches = [];
  if (sum !== Object.keys(state.cases).length) mismatches.push("阶段案卷计数与案卷总数不符");
  if (money.received + money.balance !== money.assessed) mismatches.push("双项追偿到账与余额合计不符");
  if (audit.failed) mismatches.push("案卷证据或事件账本存在核验问题");
  return {
    revision: state.revision,
    minute: state.minute,
    consistent: mismatches.length === 0,
    mismatches,
    stages: stagesCount,
    handovers: handovers(state),
    unclaimed: handovers(state).filter((row) => row.status !== "settled"),
    decisions: decisions(state),
    accountability: accountability(state),
    workload: workload(state),
    financial: { ...money },
    integrity: audit,
  };
}
