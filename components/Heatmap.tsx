"use client";
import clsx from "clsx";
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { heatLevel } from "@/lib/core/streak";
import type { DayActivity } from "@/lib/core/stats";
import type { LangCode } from "@/lib/types";

const HEAT = ["bg-heat-0", "bg-heat-1", "bg-heat-2", "bg-heat-3", "bg-heat-4"];

const total = (d: DayActivity, lang: LangCode | "all") => (lang === "all" ? d.minutes.ja + d.minutes.es + d.minutes.fr : d.minutes[lang]);

export function HeatLegend() {
  const t = useTranslations("journey");
  return (
    <div className="mt-2 flex items-center justify-end gap-1 text-[11px] text-ink-3">
      <span>{t("less")}</span>
      {HEAT.map((c, i) => (
        <span key={i} className={clsx("h-3 w-3 rounded-[3px]", c)} title={["0", "1–9", "10–19", "20–29", "≥30"][i]} />
      ))}
      <span>{t("more")}</span>
    </div>
  );
}

export function Heatmap({ data, lang, onPick }: { data: DayActivity[]; lang: LangCode | "all"; onPick?: (d: DayActivity) => void }) {
  const weeks = useMemo(() => {
    const first = new Date(data[0].date);
    const pad = (first.getDay() + 6) % 7; // Monday-first columns
    const cells: (DayActivity | null)[] = [...Array(pad).fill(null), ...data];
    const cols: (DayActivity | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) cols.push(cells.slice(i, i + 7));
    return cols;
  }, [data]);
  const [sel, setSel] = useState<string | null>(null);
  return (
    <div className="overflow-x-auto pb-1" dir="rtl">
      <div className="inline-flex gap-[3px]" dir="ltr">
        {weeks.map((w, i) => (
          <div key={i} className="flex flex-col gap-[3px]">
            {Array.from({ length: 7 }).map((_, j) => {
              const d = w[j];
              if (!d) return <span key={j} className="h-[11px] w-[11px]" />;
              const lv = heatLevel(total(d, lang));
              return (
                <button
                  key={j}
                  aria-label={`${d.date}: ${total(d, lang)} min`}
                  onClick={() => { setSel(d.date); onPick?.(d); }}
                  className={clsx("h-[11px] w-[11px] rounded-[3px]", HEAT[lv], sel === d.date && "ring-2 ring-ink ring-offset-1")}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

export function WeekStrip({ data, lang }: { data: DayActivity[]; lang: LangCode | "all" }) {
  const t = useTranslations("common");
  const last7 = data.slice(-7);
  const days = t("weekdays").split(",");
  return (
    <div className="grid grid-cols-7 gap-1.5">
      {last7.map((d) => {
        const lv = heatLevel(total(d, lang));
        const wd = (new Date(d.date).getDay() + 6) % 7;
        return (
          <div key={d.date} className="flex flex-col items-center gap-1">
            <span className={clsx("h-7 w-full rounded-lg", HEAT[lv])} />
            <span className="text-[10px] text-ink-3">{days[wd]}</span>
          </div>
        );
      })}
    </div>
  );
}

export { total as dayTotal };
