import assert from "node:assert/strict";
import test from "node:test";
import { harness } from "./scenario.js";
import { detail, list } from "../casework/projections.js";
import { integrity } from "../casework/integrity.js";
import { reconcile } from "../casework/reconciliation.js";

test("移交在接收确认前不改变承办权，确认后接收方从同一案号继续", () => {
  const app = harness(),
    { id } = app.observe();
  app.transfer(id);
  const record = app.state().cases[id];
  assert.equal(record.authority, "county");
  assert.equal(record.handovers.length, 1);
  assert.equal(record.handovers[0].status, "pending");
  app.reject(
    "assess",
    {
      actor: "territory",
      id,
      outcome: "substantiated",
      summary: "未交割即作结论",
      evidenceIds: ["E0001"],
    },
    "authority",
  );
  app.settle(id);
  assert.equal(app.state().cases[id].authority, "territory");
  assert.equal(app.state().cases[id].handovers[0].status, "settled");
  app.reject(
    "assess",
    {
      actor: "county",
      id,
      outcome: "substantiated",
      summary: "原岗位继续决定",
      evidenceIds: ["E0001"],
    },
    "authority",
  );
  app.step("assess", {
    actor: "territory",
    id,
    outcome: "substantiated",
    summary: "接收后继续调查",
    evidenceIds: ["E0001"],
  });
  assert.equal(app.state().cases[id].assessment.department, "属地执法二组");
  assert.equal(app.state().cases[id].stage, "dual");
  assert.equal(app.state().cases[id].id, id);
});

test("移交快照记录已完成工作与证据封印，取证仍可用", () => {
  const app = harness(),
    { id } = app.observe();
  app.assess(id);
  app.fine(id, 300);
  const seal = app.state().cases[id].evidenceSeal;
  app.transfer(id);
  const ho = app.state().cases[id].handovers[0];
  assert.equal(ho.snapshot.evidenceSeal, seal);
  assert.ok(ho.snapshot.completed.some((row) => row.includes("调查结论")));
  assert.ok(ho.snapshot.completed.some((row) => row.includes("行政处理")));
  const seen = detail(app.state(), id, { actor: "territory" });
  assert.equal(seen.handover.evidenceUsable, true);
  assert.ok(seen.originDecisions.some((row) => row.action === "assess"));
  assert.ok(seen.permissions.next.some((row) => row.action === "settle"));
  assert.ok(seen.permissions.blocked.some((row) => row.action === "assess"));
});

test("交割后原窗口待提交调查不再是有效决定且后续决定归属接收岗位", () => {
  const app = harness(),
    { id } = app.observe();
  app.transfer(id);
  app.settle(id);
  const from = detail(app.state(), id, { actor: "county" });
  assert.equal(from.handover.priorWindowVoid, true);
  assert.equal(from.permissions.holdsAuthority, false);
  assert.ok(from.permissions.blocked.some((row) => row.reason.includes("承办权在属地执法二组")));
  app.step("assess", {
    actor: "territory",
    id,
    outcome: "unsubstantiated",
    summary: "接收岗位结论",
    evidenceIds: ["E0001"],
  });
  const audit = reconcile(app.state());
  assert.equal(audit.decisions[0].authorityName, "属地执法二组");
  assert.equal(audit.handovers[0].status, "settled");
  assert.equal(audit.unclaimed.length, 0);
});

test("未接收的移交出现在接手清单，重复移交与越权交割被拒绝", () => {
  const app = harness(),
    { id } = app.observe();
  app.transfer(id);
  app.reject("settle", { actor: "county", id, summary: "原岗位自认交割" }, "role");
  app.reject("transfer", { actor: "county", id, to: "territory", note: "重复" }, "handover");
  app.reject("transfer", { actor: "territory", id, to: "county", note: "非承办" }, "authority");
  const audit = reconcile(app.state());
  assert.equal(audit.unclaimed.length, 1);
  assert.equal(audit.unclaimed[0].takeover, "没人接手");
  assert.equal(list(app.state()).cases[0].handover.status, "pending");
  assert.equal(integrity(app.state()).failed, 0);
});

test("未选案卷列表只带轻量移交状态，打开时才读取完整移交与历史决定", () => {
  const app = harness(),
    { id } = app.observe();
  app.step("investigate", { actor: "county", id, summary: "属地启动合成调查" });
  app.transfer(id);
  const index = list(app.state()).cases[0];
  assert.deepEqual(index.handover, { status: "pending", from: "county", to: "territory", at: 1 });
  assert.equal(JSON.stringify(index).includes("移交二组继续办理"), false);
  assert.equal(index.authority, "county");
  assert.equal("handovers" in index, false);
  assert.equal("originDecisions" in index, false);
  const opened = detail(app.state(), id, { actor: "territory" });
  assert.ok(opened.handover.latest.snapshot.completed.length > 0);
  assert.equal(opened.permissions.next.some((row) => row.action === "settle"), true);
  const stranger = detail(app.state(), id, { actor: "rescue" });
  assert.deepEqual(stranger.originDecisions, []);
  assert.deepEqual(Object.keys(stranger.handover.latest.snapshot).sort(), ["completed", "evidenceCount", "stage"]);
  const auditor = detail(app.state(), id, { actor: "oversight" });
  assert.ok(auditor.originDecisions.length > 0);
  assert.equal(auditor.permissions.actor, null);
  assert.equal(auditor.permissions.holdsAuthority, false);
  assert.deepEqual(auditor.permissions.next, []);
});
