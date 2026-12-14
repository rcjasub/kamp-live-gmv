import { motion, useReducedMotion } from "framer-motion";
import { useId, useLayoutEffect, useRef, useState } from "react";

import HoverTraceBarChart from "@/components/ui/hover-trace-bar-chart";

export type SalesBlock = {
  start: string;
  end: string;
  gmv: number;
  orderedGmv: number;
  orders: number;
  units: number;
  refunded: number;
};

type View = "kept" | "ordered";
const VIEWS: { id: View; label: string; caption: string; note: string }[] = [
  {
    id: "kept",
    label: "Kept",
    caption: "Sales kept in these 10 minutes",
    note: "Completed orders only: the money the brand kept.",
  },
  {
    id: "ordered",
    label: "Ordered",
    caption: "Ordered in these 10 minutes",
    note: "Also counts orders refunded later, because the buyer still bought during the stream.",
  },
];

/** "20:30" -> "8:30 PM" */
const to12 = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const money = (v: number) => "$" + v.toLocaleString("en-US", { maximumFractionDigits: 0 });

/** Sales per 10-minute block as bars, switchable between money kept and everything ordered, on one shared scale. */
export default function SalesBars({ title, blocks }: { title: string; blocks: SalesBlock[] }) {
  const reduce = !!useReducedMotion();
  const uid = useId().replace(/:/g, "");
  const rootRef = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(900);
  const [view, setView] = useState<View>("kept");

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.getBoundingClientRect().width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const narrow = w < 600;
  const current = VIEWS.find((v) => v.id === view)!;
  // the same top for both views, so switching shows how much each bar grows
  const yMax = Math.max(...blocks.map((b) => b.orderedGmv)) * 1.08; // headroom for the value label

  return (
    <div
      ref={rootRef}
      className={`w-full max-w-[980px] rounded-[28px] bg-white text-[#1d1d1f] shadow-[0_0_0_1px_rgba(0,0,0,.05),0_24px_48px_-28px_rgba(0,0,0,.35)] ${narrow ? "p-4" : "p-6"}`}
    >
      <header className={`flex justify-between gap-3 ${narrow ? "flex-col" : "items-start"}`}>
        <div className="min-w-0">
          <h3 className={`font-semibold tracking-[-0.022em] ${narrow ? "text-[19px]" : "text-[22px]"}`}>{title}</h3>
          <p className="text-[13px] text-[#6e6e73]">{current.note} Point at a bar to see that time.</p>
        </div>
        <div
          role="radiogroup"
          aria-label="Which sales"
          className="relative flex shrink-0 self-start rounded-full bg-[#f2f2f4] p-[3px] shadow-[inset_0_1px_2px_rgba(0,0,0,.06)]"
        >
          {VIEWS.map((o, idx) => {
            const active = o.id === view;
            return (
              <button
                key={o.id}
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                onClick={() => setView(o.id)}
                onKeyDown={(e) => {
                  const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
                  if (!dir) return;
                  e.preventDefault();
                  const next = (idx + dir + VIEWS.length) % VIEWS.length;
                  setView(VIEWS[next].id);
                  (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
                }}
                className={`relative z-0 rounded-full px-3 py-[5px] text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#0071e3]/60 ${active ? "text-[#1d1d1f]" : "text-[#6e6e73] hover:text-[#1d1d1f]"}`}
              >
                {active && (
                  <motion.span
                    layoutId={`${uid}-seg`}
                    className="absolute inset-0 -z-10 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,.12),0_3px_8px_-2px_rgba(0,0,0,.12)]"
                    transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 38 }}
                  />
                )}
                {o.label}
              </button>
            );
          })}
        </div>
      </header>

      <div className="-mx-4 mt-1" style={{ height: narrow ? 300 : 350 }}>
        <HoverTraceBarChart
          data={blocks.map((b) => ({
            label: b.start,
            value: view === "kept" ? b.gmv : b.orderedGmv,
            detail:
              view === "kept"
                ? `${b.orders} orders · ${b.units} units`
                : b.refunded
                  ? `incl. ${money(b.orderedGmv - b.gmv)} from ${b.refunded} refunded ${b.refunded === 1 ? "order" : "orders"}`
                  : "no refunds in this block",
          }))}
          valueCaption={current.caption}
          categoryCaption="Time (Eastern)"
          formatCategory={(d, i) => `${to12(d.label)}–${to12(blocks[i].end)}`}
          tickFormatter={(l) => to12(l)}
          tickInterval={narrow ? 5 : 2}
          yMax={yMax}
          colors={
            view === "kept"
              ? { light: ["#257de0"], dark: ["#338ced"] }
              : { light: ["#6e56cf"], dark: ["#8e7ae0"] }
          }
        />
      </div>
    </div>
  );
}
