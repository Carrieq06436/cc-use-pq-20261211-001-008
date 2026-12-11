import { button, el, metrics, status, table, minute } from "./ui.js";
import { get, submitter } from "./api.js";

const post = () => (new URLSearchParams(location.search).get("post") === "territory" ? "territory" : "county");

export async function show(root, signal) {
  const feedback = el("div", { "aria-live": "polite" }),
    content = el("div");
  const refresh = button("刷新联办案卷");
  let sequence = 0,
    openId = null;
  const sender = submitter({ feedback, signal, onSuccess: reload });
  async function reload() {
    const n = ++sequence;
    const [cases, raw] = await Promise.all([get("cases", { signal }), get("departments", { signal })]);
    if (signal.aborted || n !== sequence) return;
    content.dataset.revision = cases.revision;
    const me = post(),
      self = raw.departments.find((row) => row.id === me);
    content.replaceChildren(
      metrics([
        ["未闭环案卷", cases.cases.filter((row) => row.stage !== "closed").length],
        ["当前时点", minute(cases.minute)],
        ["部门", self.name],
      ]),
      table(
        "联办案卷",
        ["案号", "风险点", "阶段", "调查结果", "行政处理", "救援核算", "承办", "操作"],
        cases.cases.map((row) => {
          const open = button("办理 " + row.id);
          open.addEventListener("click", () => {
            openId = row.id;
            content.replaceChildren(status("正在读取案卷 " + row.id + "…"));
            reload();
          });
          return [
            row.id,
            row.point,
            row.status,
            row.assessment?.outcome ?? "—",
            row.fine?.status ?? "待核",
            row.rescue?.status ?? "待核",
            row.handover ? (row.handover.status === "settled" ? "已交割" : "待接收") : "—",
            open,
          ];
        }),
      ),
    );
    if (openId) {
      const row = cases.cases.find((item) => item.id === openId);
      if (row) {
        const { apply } = await import("./handover.js"),
          holder = el("div");
        content.append(holder);
        await apply(holder, row, cases.revision, cases.minute, sender.send, signal, me);
      }
    }
  }
  refresh.addEventListener("click", () => reload());
  root.replaceChildren(el("h1", {}, "属地执法"), feedback, refresh, content);
  await reload();
}
