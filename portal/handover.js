import { button, el, field, form, input, metrics, panel, status, table, minute } from "./ui.js";
import { get, query, submitter } from "./api.js";

function post() {
  return new URLSearchParams(location.search).get("post") === "territory" ? "territory" : "county";
}
const names = { county: "属地执法", territory: "属地执法二组" };
const named = (id) => names[id] ?? id;
function handoverNote(data) {
  const ho = data.handover?.latest;
  if (!ho) return null;
  const mine = ho.to === post();
  const outgoing = ho.from === post();
  if (ho.status === "pending" && mine)
    return status(
      "移交尚未交割：承办权仍在" + named(ho.from) + "。证据移交不等于承办权生效，交割前请勿重复确认调查。",
    );
  if (ho.status === "pending" && outgoing)
    return status("已发出移交，等待接收岗位确认交割。证据材料仍可核对。");
  if (ho.status === "settled" && outgoing)
    return status(
      "移交已交割，承办权已转至接收岗位；本窗口待提交的调查不再作为有效决定，请勿重复提交。",
      true,
    );
  if (ho.status === "settled" && mine)
    return status("已确认交割，承办权在本岗位。原岗位已完成的取证与结论见移交清单，可从同一案号继续。");
  return null;
}
function handoverPanel(data) {
  const ho = data.handover?.latest;
  if (!ho) return null;
  return panel(
    el("h3", {}, "承办权移交与接收情况"),
    metrics([
      ["移交序号", ho.sequence],
      ["发出岗位", named(ho.from)],
      ["接收岗位", named(ho.to)],
      ["移交状态", ho.status === "settled" ? "已交割" : "待接收"],
      ["发出时点", minute(ho.sentMinute)],
      ["交割确认", ho.settled ? ho.settled.department + " · " + minute(ho.settled.minute) : "尚未确认"],
      ["证据可用", data.handover.evidenceUsable ? "原岗位取证封印仍有效" : "证据封印已变化，请重新核对"],
    ]),
    el("p", {}, "移交说明：" + ho.note),
    table(
      ho.status === "settled" ? "交割时已完成的工作" : "移交时已完成的工作",
      ["事项"],
      (ho.snapshot.completed ?? []).map((item) => [item]),
    ),
    ho.settled?.summary ? el("p", {}, "交割确认：" + ho.settled.summary) : null,
  );
}
function decisionPanel(data) {
  if (!data.originDecisions?.length) return null;
  return table(
    "原岗位已作出的决定",
    ["时点", "决定", "岗位", "说明"],
    data.originDecisions.map((row) => [minute(row.minute), row.label, row.departmentName, row.summary]),
  );
}
function chooseEvidence(record) {
  const wrap = el("fieldset");
  wrap.append(el("legend", {}, "调查采用的证据"));
  for (const item of record.evidence) {
    const control = input("evidenceIds", item.id, {
      type: "checkbox",
      value: item.id,
    });
    control.value = item.id;
    wrap.append(field(item.name, control));
  }
  return wrap;
}
function outcomeSelect() {
  const s = document.createElement("select");
  s.name = "outcome";
  for (const [v, t] of [
    ["substantiated", "属实"],
    ["unsubstantiated", "不属实"],
    ["inconclusive", "待补证"],
  ]) {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = t;
    s.append(o);
  }
  return s;
}
function can(data, action) {
  return data.permissions?.next.some((row) => row.action === action) ?? true;
}
function blocked(data, action) {
  return data.permissions?.blocked.find((row) => row.action === action) ?? null;
}
function transferForm(record, revision, now, send, actor) {
  const options = ["county", "territory"].filter((id) => id !== actor);
  const to = document.createElement("select");
  to.name = "to";
  for (const id of options) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = id === "county" ? "属地执法" : "属地执法二组";
    to.append(option);
  }
  return form(
    [
      field("接收岗位", to),
      field("移交说明", input("note", "合成案卷承办权移交", { required: true, maxlength: 180 })),
    ],
    "发出移交",
    (values) =>
      send({
        action: "transfer",
        actor,
        revision,
        minute: now,
        id: record.id,
        to: values.to,
        note: values.note,
      }),
  );
}
function settleForm(record, revision, now, send, actor) {
  return form(
    [field("交割确认", input("summary", "接收岗位核对原取证无误，同意接手", { required: true, maxlength: 180 }))],
    "确定交割",
    (values) =>
      send({
        action: "settle",
        actor,
        revision,
        minute: now,
        id: record.id,
        summary: values.summary,
      }),
  );
}
function work(data, revision, now, send) {
  const record = data,
    me = post(),
    actions = [],
    blockedAssess = blocked(data, "assess");
  if (["signal", "investigating"].includes(record.stage) && can(data, "assess"))
    actions.push(
      form(
        [field("调查结论", outcomeSelect()), field("结论说明", el("textarea", { name: "summary", required: true }, "核对合成证据后填写")), chooseEvidence(record)],
        "确认调查",
        (v) =>
          send({
            action: "assess",
            actor: me,
            revision,
            minute: now,
            id: record.id,
            outcome: v.outcome,
            summary: v.summary,
            evidenceIds: [...document.querySelectorAll('input[name="evidenceIds"]:checked')].map((x) => x.value),
          }),
      ),
    );
  if (blockedAssess)
    actions.push(
      panel(
        el("h3", {}, "当前不能提交调查"),
        status(blockedAssess.reason, true),
      ),
    );
  if (record.stage === "signal" && can(data, "investigate"))
    actions.push(
      form(
        [field("调查分派说明", input("summary", "属地部门开始合成调查", { required: true }))],
        "启动调查",
        (v) =>
          send({
            action: "investigate",
            actor: me,
            revision,
            minute: now,
            id: record.id,
            summary: v.summary,
          }),
      ),
    );
  if (record.stage === "dual" && !record.fine && can(data, "fine"))
    actions.push(
      form(
        [
          field("行政处理金额", input("amount", 0, { type: "number", min: 0, max: 1000000 })),
          field("处理依据", input("reference", "合成规则 R-1", { required: true })),
        ],
        "核定行政处理",
        (v) =>
          send({
            action: "fine",
            actor: me,
            revision,
            minute: now,
            id: record.id,
            amount: Number(v.amount),
            reference: v.reference,
          }),
      ),
    );
  if (record.stage === "remedy" && record.remedy && can(data, "remedy"))
    actions.push(
      form(
        [
          field("完成比例", input("percent", 50, { type: "number", min: 0, max: 100 })),
          field("进度说明", input("note", "合成整改已启动", { required: true })),
        ],
        "登记整改进度",
        (v) =>
          send({
            action: "remedy",
            actor: me,
            revision,
            minute: now,
            id: record.id,
            percent: Number(v.percent),
            note: v.note,
          }),
      ),
    );
  if (record.fine && can(data, "collectFine")) {
    const received = record.fine.receipts.reduce((sum, row) => sum + row.amount, 0),
      balance = record.fine.amount - received;
    if (balance > 0)
      actions.push(
        form(
          [
            field("行政到账凭据", input("reference", "FINE-PAY-" + record.id, { required: true })),
            field("到账金额", input("amount", balance, { type: "number", min: 1, max: balance, required: true })),
          ],
          "登记行政处理到账",
          (v) =>
            send({
              action: "collectFine",
              actor: me,
              revision,
              minute: now,
              id: record.id,
              reference: v.reference,
              amount: Number(v.amount),
            }),
        ),
      );
  }
  if (record.fine)
    actions.push(
      table("行政处理到账", ["凭据", "金额", "时点"], record.fine.receipts.map((row) => [row.reference, row.amount, minute(row.minute)])),
    );
  if (can(data, "transfer")) actions.push(transferForm(record, revision, now, send, me));
  if (can(data, "settle")) actions.push(settleForm(record, revision, now, send, me));
  return panel(
    el("h3", {}, record.id + " · " + record.point + " · " + record.status),
    el("p", {}, record.summary),
    el("p", { class: "muted" }, "承办岗位：" + (data.permissions?.authorityName ?? "属地执法") + (data.permissions?.actorName ? " · 当前岗位：" + data.permissions.actorName : "")),
    handoverNote(data),
    record.assessment && el("p", {}, "调查：" + record.assessment.outcome + " · " + record.assessment.summary),
    handoverPanel(data),
    decisionPanel(data),
    ...actions,
  );
}
export async function apply(content, record, revision, now, send, signal, actor) {
  const me = actor ?? post();
  const full = await get("case?" + query({ id: record.id, actor: me }), { signal });
  if (signal.aborted) return;
  content.replaceChildren(work(full, revision, now, send));
}
