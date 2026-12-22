"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import clsx from "clsx";
import { AlertTriangle, Check, FlaskConical, ShieldAlert, X } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { Button, Card, Pill, Segmented, SectionTitle } from "@/components/ui";
import { useApp } from "@/lib/store";
import { findText } from "@/lib/content";
import { sentenceText } from "@/components/Reader";
import { useL } from "@/lib/l10n";
import type { L10n } from "@/lib/types";

type Metric = { name: L10n; value: string; target: string; ok: boolean; trend: number[] };

const METRICS: Metric[] = [
  { name: { zh: "坚持（每周学习天数）", en: "Consistency (days/week)" }, value: "5.4", target: "≥ 5", ok: true, trend: [4, 5, 5, 6, 4, 5, 6, 5] },
  { name: { zh: "单段时长中位数", en: "Median session length" }, value: "13.2 min", target: "8–15", ok: true, trend: [11, 12, 14, 16, 15, 14, 13, 13] },
  { name: { zh: "超过 15 分钟的段", en: "Sessions > 15 min" }, value: "14%", target: "≤ 10%", ok: false, trend: [8, 9, 12, 15, 16, 13, 15, 14] },
  { name: { zh: "记忆效果（回忆成功率）", en: "Recall rate" }, value: "88%", target: "85–92%", ok: true, trend: [84, 86, 87, 89, 88, 90, 88, 88] },
  { name: { zh: "日语已掌握词数", en: "Japanese words mastered" }, value: "126", target: "200 @ W8", ok: true, trend: [33, 45, 58, 66, 79, 97, 112, 126] },
  { name: { zh: "有趣（好评比例）", en: "Fun (thumbs-up rate)" }, value: "83%", target: "≥ 80%", ok: true, trend: [78, 80, 82, 81, 85, 84, 83, 83] },
  { name: { zh: "主动性（新话题/周）", en: "New topics / week" }, value: "2", target: "≥ 3", ok: false, trend: [4, 3, 3, 2, 3, 2, 2, 2] },
];

const EVALS = [
  { lang: "ja", first: 92, repaired: 100, q8: 4.4, recall: 93, fpr: 6 },
  { lang: "es", first: 95, repaired: 100, q8: 4.5, recall: 91, fpr: 8 },
  { lang: "fr", first: 88, repaired: 98, q8: 4.3, recall: 90, fpr: 9 },
];

function Spark({ v, ok }: { v: number[]; ok: boolean }) {
  const max = Math.max(...v);
  const min = Math.min(...v);
  const pts = v.map((x, i) => `${(i * 60) / (v.length - 1)},${18 - ((x - min) / (max - min || 1)) * 16}`).join(" ");
  return (
    <svg width="60" height="20" aria-hidden>
      <polyline points={pts} fill="none" stroke={ok ? "var(--color-ok)" : "var(--color-bad)"} strokeWidth="1.8" />
    </svg>
  );
}

export default function Admin() {
  const t = useTranslations("admin");
  const L = useL();
  const app = useApp();
  const [role, setRole] = useState<"admin" | "learner">("admin");
  const asAdmin = role === "admin";
  const [reviewed, setReviewed] = useState<Record<string, "ok" | "bad">>({});
  const flagged = app.flagged.map((k) => {
    const [id, i] = k.split(":");
    const text = findText(id);
    return text ? { k, s: sentenceText(text.sentences[Number(i)], text.lang), lang: text.lang } : null;
  }).filter(Boolean) as { k: string; s: string; lang: string }[];
  const queue = [...flagged, { k: "seed1", s: "喫茶店で本を読みます。", lang: "ja" }, { k: "seed2", s: "Il préfère le thé.", lang: "fr" }];

  return (
    <div className="min-h-dvh pb-10">
      <TopBar where={t("where")} back />
      <div className="px-5">
        <Segmented value={role} onChange={setRole} options={[{ value: "admin", label: t("asAdmin") }, { value: "learner", label: t("asLearner") }]} />
        {!asAdmin ? (
          <Card className="mt-4 flex items-center gap-3 text-sm"><ShieldAlert size={20} className="text-bad" />{t("denied")}</Card>
        ) : (
          <>
            <SectionTitle>{t("weekly")}</SectionTitle>
            <Card className="p-0">
              <table className="w-full text-left text-xs">
                <thead className="text-ink-3"><tr><th className="p-3 font-medium">{t("metric")}</th><th className="font-medium">{t("value")}</th><th className="font-medium">{t("target")}</th><th className="pr-3 font-medium">{t("trend")}</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {METRICS.map((m, i) => (
                    <tr key={i}>
                      <td className="p-3">{L(m.name)}</td>
                      <td className={clsx("font-semibold", m.ok ? "text-ok" : "text-bad")}>{m.ok ? "✓" : "✗"} {m.value}</td>
                      <td className="text-ink-2">{m.target}</td>
                      <td className="pr-3"><Spark v={m.trend} ok={m.ok} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>

            <SectionTitle>{t("diagnosis")}</SectionTitle>
            <Card tone="output">
              <div className="flex items-center gap-2"><AlertTriangle size={16} className="text-output-ink" /><p className="font-semibold">{t("diagTitle")}</p><Pill className="ml-auto">{t("open")}</Pill></div>
              <p className="mt-2 text-xs text-ink-2">{t("diagData")}</p>
              <div className="mt-2 space-y-1 text-sm">
                <p><span className="text-ink-3">{t("hypothesis")}：</span>{t("diagHyp")}</p>
                <p><span className="text-ink-3">{t("lever")}：</span>{t("diagLever")}</p>
                <p><span className="text-ink-3">{t("rule")}：</span>{t("diagRule")}</p>
              </div>
            </Card>

            <SectionTitle>{t("experiments")}</SectionTitle>
            <Card className="text-sm">
              <div className="flex items-center gap-2"><FlaskConical size={16} /><p className="font-semibold">exp-001 · output_step_optional</p></div>
              <p className="mt-1 text-xs text-ink-2">ABAB · {t("expPeriod")}</p>
              <div className="mt-2 grid grid-cols-4 gap-1 text-center text-[11px]">
                {["A", "B", "A", "B"].map((p, i) => (
                  <span key={i} className={clsx("rounded-lg py-1", i < 2 ? "bg-ok-soft text-ok" : "bg-surface-2 text-ink-3")}>{p} · W{i + 1}</span>
                ))}
              </div>
            </Card>

            <SectionTitle>{t("evals")}</SectionTitle>
            <Card className="p-0">
              <table className="w-full text-center text-xs">
                <thead className="text-ink-3"><tr><th className="p-2 font-medium">{t("lang")}</th><th className="font-medium">{t("firstPass")}</th><th className="font-medium">{t("repaired")}</th><th className="font-medium">Q8</th><th className="font-medium">{t("recall")}</th><th className="pr-2 font-medium">{t("fpr")}</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {EVALS.map((e) => (
                    <tr key={e.lang}>
                      <td className="p-2 font-semibold">{e.lang}</td>
                      <td className={e.first >= 90 ? "text-ok" : "text-bad"}>{e.first}%</td>
                      <td className={e.repaired >= 99 ? "text-ok" : "text-bad"}>{e.repaired}%</td>
                      <td className={e.q8 >= 4.2 ? "text-ok" : "text-bad"}>{e.q8}</td>
                      <td className={e.recall >= 90 ? "text-ok" : "text-bad"}>{e.recall}%</td>
                      <td className={clsx("pr-2", e.fpr <= 10 ? "text-ok" : "text-bad")}>{e.fpr}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <p className="mt-1 text-[11px] text-ink-3">{t("evalNote")}</p>

            <SectionTitle>{t("queue", { n: queue.length })}</SectionTitle>
            <div className="space-y-2">
              {queue.map((q) => (
                <Card key={q.k} className="text-sm">
                  <p className={clsx(q.lang === "ja" && "font-jp")}>{q.s}</p>
                  {reviewed[q.k] ? (
                    <p className="mt-2 text-xs text-ink-3">{reviewed[q.k] === "bad" ? t("toEval") : t("dismissed")}</p>
                  ) : (
                    <div className="mt-2 flex gap-2">
                      <Button variant="soft" className="min-h-9 px-3 text-xs" onClick={() => setReviewed({ ...reviewed, [q.k]: "bad" })}><X size={14} />{t("confirmIssue")}</Button>
                      <Button variant="soft" className="min-h-9 px-3 text-xs" onClick={() => setReviewed({ ...reviewed, [q.k]: "ok" })}><Check size={14} />{t("fine")}</Button>
                    </div>
                  )}
                </Card>
              ))}
            </div>

            <SectionTitle>{t("cost")}</SectionTitle>
            <Card className="grid grid-cols-3 text-center">
              <div><p className="text-lg font-bold">$0.11</p><p className="text-[11px] text-ink-3">{t("perUserDay")}</p></div>
              <div><p className="text-lg font-bold">$0.25</p><p className="text-[11px] text-ink-3">{t("budget")}</p></div>
              <div><p className="text-lg font-bold text-ok">OK</p><p className="text-[11px] text-ink-3">{t("alert")}</p></div>
            </Card>

            <SectionTitle>{t("flags")}</SectionTitle>
            <Card className="divide-y divide-line p-0 text-xs">
              {[["daily_new_limit", "10"], ["r3_delay_reviews", "3"], ["output_step_optional", "B: true"], ["gen_style", "default"], ["fsrs_retention", "0.90"]].map(([k, v]) => (
                <div key={k} className="flex justify-between p-3"><code>{k}</code><span className="text-ink-2">{v}</span></div>
              ))}
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
