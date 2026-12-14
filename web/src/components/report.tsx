/** The report's sections. Everything is read from report.json, which analysis.py writes. */
import type { ReactNode } from "react";

import report from "@/data/report.json";

export type Report = typeof report;

export const money = (v: number, cents = false) =>
  "$" + v.toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
export const num = (v: number) => v.toLocaleString("en-US");
/** "20:30" -> "8:30 PM" */
const t12 = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

/** **bold** in generated text becomes <strong> */
export function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split("**").map((t, i) =>
        i % 2 ? (
          <strong key={i} className="font-semibold text-[#1d1d1f]">
            {t}
          </strong>
        ) : (
          t
        ),
      )}
    </>
  );
}

export function Section({ id, eyebrow, title, intro, children }: {
  id: string; eyebrow: string; title: string; intro?: ReactNode; children: ReactNode;
}) {
  return (
    <section id={id} className="w-full max-w-[980px] scroll-mt-20">
      <p className="text-[12px] font-semibold uppercase tracking-wide text-[#257de0]">{eyebrow}</p>
      <h2 className="mt-1 text-[24px] font-semibold tracking-tight text-[#1d1d1f] sm:text-[28px]">{title}</h2>
      {intro && <p className="mt-1.5 max-w-[680px] text-[15px] leading-relaxed text-[#6e6e73]">{intro}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

export const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <div className={`rounded-[20px] bg-white p-5 shadow-[0_0_0_1px_rgba(0,0,0,.05)] ${className}`}>{children}</div>
);

const Check = () => (
  <svg viewBox="0 0 20 20" width={18} height={18} aria-hidden="true" className="shrink-0">
    <circle cx="10" cy="10" r="10" fill="#0aac23" />
    <path d="M6 10.5l2.6 2.6L14.2 7.4" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const Cross = () => (
  <svg viewBox="0 0 20 20" width={18} height={18} aria-hidden="true" className="shrink-0">
    <circle cx="10" cy="10" r="10" fill="#dc3c3d" />
    <path d="M7 7l6 6M13 7l-6 6" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

/** collapsible "show me everything" table */
export function More({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="group mt-3 rounded-[16px] bg-white shadow-[0_0_0_1px_rgba(0,0,0,.05)]">
      <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-3.5 text-[14px] font-medium text-[#1d1d1f] [&::-webkit-details-marker]:hidden">
        {summary}
        <span className="text-[#86868b] transition-transform group-open:rotate-90">›</span>
      </summary>
      <div className="overflow-x-auto px-5 pb-4">{children}</div>
    </details>
  );
}

const th = "py-2 pr-4 text-left text-[12px] font-medium text-[#86868b] whitespace-nowrap";
const td = "py-2 pr-4 text-[13px] text-[#1d1d1f] whitespace-nowrap";
const tdNum = `${td} text-right tabular-nums`;
const thNum = `${th} text-right`;

// ---------------------------------------------------------------- headline numbers
export function Kpis({ r }: { r: Report }) {
  const tiles = [
    { label: "GMV", value: money(r.total), note: "completed orders, after discounts" },
    { label: "Orders", value: num(r.orders), note: "real, completed sales" },
    { label: "Average order", value: money(r.aov, true), note: "GMV ÷ orders" },
    { label: "Not counted", value: money(r.refundedGmv), note: `${r.refundedOrders} refunded · ${r.cancelledOrders} cancelled` },
  ];
  return (
    <div className="grid w-full max-w-[980px] grid-cols-2 gap-3 sm:grid-cols-4">
      {tiles.map((t) => (
        <Card key={t.label} className="p-4 sm:p-5">
          <p className="text-[12px] font-medium text-[#6e6e73]">{t.label}</p>
          <p className="mt-1 text-[24px] font-semibold tabular-nums tracking-tight text-[#1d1d1f] sm:text-[28px]">{t.value}</p>
          <p className="text-[12px] text-[#86868b]">{t.note}</p>
        </Card>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- products
export function Products({ r, cards = true }: { r: Report; cards?: boolean }) {
  return (
    <>
      <div className={cards ? "grid gap-3 sm:grid-cols-3" : "hidden"}>
        {r.products.slice(0, 3).map((p, i) => (
          <Card key={p.name}>
            <p className="text-[12px] font-medium text-[#6e6e73]">#{i + 1}</p>
            <p className="mt-0.5 truncate text-[15px] font-semibold text-[#1d1d1f]">{p.name}</p>
            <p className="mt-2 text-[26px] font-semibold tabular-nums tracking-tight text-[#1d1d1f]">{money(p.gmv)}</p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#eef3fa]">
              <div className="h-full rounded-full bg-[#257de0]" style={{ width: `${(p.gmv / r.products[0].gmv) * 100}%` }} />
            </div>
            <p className="mt-2 text-[12px] text-[#6e6e73]">
              {p.share.toFixed(1)}% of GMV · {num(p.units)} units · {num(p.orders)} orders
            </p>
          </Card>
        ))}
      </div>
      {r.caveats.map((c) => (
        <p key={c} className="mt-3 rounded-[16px] bg-[#fff8e6] px-4 py-3 text-[13.5px] leading-relaxed text-[#5c4300]">
          <span className="font-semibold">Worth knowing: </span>
          {c}
        </p>
      ))}
      <More summary={`All ${r.products.length} products`}>
        <table className="w-full">
          <thead>
            <tr>
              <th className={th}>Product</th><th className={thNum}>Kept</th><th className={thNum}>Share</th>
              <th className={thNum}>Units</th><th className={thNum}>Orders</th><th className={thNum}>Cancelled</th>
              <th className={thNum}>Refunded</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#f0f0f2]">
            {r.products.map((p) => (
              <tr key={p.name}>
                <td className={td}>{p.name}</td><td className={tdNum}>{money(p.gmv, true)}</td><td className={tdNum}>{p.share.toFixed(1)}%</td>
                <td className={tdNum}>{num(p.units)}</td><td className={tdNum}>{num(p.orders)}</td>
                <td className={tdNum}>{p.cancelled}</td><td className={tdNum}>{p.refunded}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </More>
    </>
  );
}

// ---------------------------------------------------------------- what to push next
export function NextStream({ r }: { r: Report }) {
  return (
    <>
      <ol className="grid gap-3 sm:grid-cols-2">
        {r.notes.map((n, i) => (
          <li key={i} className={`flex gap-3 rounded-[20px] bg-white p-5 shadow-[0_0_0_1px_rgba(0,0,0,.05)] ${i === r.notes.length - 1 && r.notes.length % 2 ? "sm:col-span-2" : ""}`}>
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#eef3fa] text-[13px] font-semibold text-[#257de0]">
              {i + 1}
            </span>
            <p className="text-[14.5px] leading-relaxed text-[#424245]">
              <Rich text={n} />
            </p>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[12.5px] text-[#86868b]">
        Written automatically from the orders by a few simple rules, so check them against what actually happened on air.
      </p>
    </>
  );
}

// ---------------------------------------------------------------- cleaning
export function Cleaning({ r }: { r: Report }) {
  const removed = r.cleaning.filter((c) => c.removed > 0);
  const nothing = r.cleaning.filter((c) => c.removed === 0);
  const cancelled = r.cleaning.find((c) => c.rule === "Cancelled orders")?.removed ?? 0;
  const refunded = r.cleaning.find((c) => c.rule === "Refunded orders")?.removed ?? 0;
  const other = r.rawRows - r.orders - cancelled - refunded;
  const parts = [
    { label: "Counted as sales", n: r.orders, color: "#257de0", text: "text-white" },
    { label: "Cancelled", n: cancelled, color: "#9c9ca3", text: "text-white" },
    { label: "Refunded", n: refunded, color: "#c7c7cc", text: "text-[#1d1d1f]" },
    { label: "Bad rows", n: other, color: "#1d1d1f", text: "text-white" },
  ];
  return (
    <>
      <Card>
        <p className="text-[15px] text-[#1d1d1f]">
          <span className="font-semibold tabular-nums">{num(r.rawRows)}</span> rows in the export →{" "}
          <span className="font-semibold tabular-nums">{num(r.orders)}</span> sales counted
        </p>
        <div className="mt-3 flex h-3 gap-[2px] overflow-hidden rounded-full" role="img" aria-label="Where every row went">
          {parts.map((p) => (
            <div key={p.label} style={{ flexGrow: p.n, minWidth: p.n ? 4 : 0, background: p.color }} title={`${p.label}: ${p.n}`} />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[12.5px] text-[#6e6e73]">
          {parts.map((p) => (
            <span key={p.label} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: p.color }} />
              {p.label} <span className="font-semibold tabular-nums text-[#1d1d1f]">{num(p.n)}</span>
            </span>
          ))}
        </div>
      </Card>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Card>
          <h3 className="text-[15px] font-semibold text-[#1d1d1f]">Taken out</h3>
          <ul className="mt-2 divide-y divide-[#f0f0f2]">
            {removed.map((c) => (
              <li key={c.rule} className="flex gap-3 py-2.5">
                <span className="w-10 shrink-0 text-right text-[15px] font-semibold tabular-nums text-[#1d1d1f]">{c.removed}</span>
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-[#1d1d1f]">{c.rule}</p>
                  <p className="text-[13px] text-[#6e6e73]">{c.reason}</p>
                  {c.examples.length > 0 && <Ids ids={c.examples} />}
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <h3 className="text-[15px] font-semibold text-[#1d1d1f]">Fixed and kept</h3>
          <p className="text-[13px] text-[#6e6e73]">Just messy formatting: the sale itself was fine.</p>
          <ul className="mt-2 divide-y divide-[#f0f0f2]">
            {r.fixes.map((f) => (
              <li key={f.issue} className="flex gap-3 py-2.5">
                <span className="w-10 shrink-0 text-right text-[15px] font-semibold tabular-nums text-[#1d1d1f]">{f.rows}</span>
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-[#1d1d1f]">{f.issue}</p>
                  <p className="text-[13px] text-[#6e6e73]">{f.action}</p>
                  <Ids ids={f.examples} />
                </div>
              </li>
            ))}
          </ul>
          {nothing.length > 0 && (
            <p className="mt-3 border-t border-[#f0f0f2] pt-3 text-[12.5px] text-[#86868b]">
              Also checked, nothing found: {nothing.map((c) => c.rule.toLowerCase()).join(", ")}.
            </p>
          )}
        </Card>
      </div>
    </>
  );
}

const Ids = ({ ids }: { ids: string[] }) => (
  <div className="mt-1 flex flex-wrap gap-1">
    {ids.map((id) => (
      <code key={id} className="rounded-md bg-[#f5f5f7] px-1.5 py-0.5 font-mono text-[11.5px] text-[#424245]">
        {id}
      </code>
    ))}
  </div>
);

// ---------------------------------------------------------------- method + checks
export function Method({ r }: { r: Report }) {
  const items = [
    { t: "Sales (GMV)", d: <>Quantity × price − discount, added up over <b className="font-semibold text-[#1d1d1f]">completed</b> orders.</> },
    { t: "Discounts", d: <>A dollar amount for the whole order line, not per item. Checked in the data, not assumed.</> },
    { t: "Time", d: <>Eastern Time. The stream runs {t12(r.blockTable[0].start)}–{t12(r.blockTable[r.blockTable.length - 1].end)}, split into {r.blocks.length} blocks of 10 minutes.</> },
    {
      t: "Refunds",
      d: (
        <>
          Left out of the main number, because the money went back. Counting them, sales were {money(r.orderedTotal)}: the
          chart's Ordered view shows this, since a refund days later doesn't mean the pitch failed. Cancelled orders count in neither.
        </>
      ),
    },
  ];
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {items.map((i) => (
          <Card key={i.t}>
            <p className="text-[14px] font-semibold text-[#1d1d1f]">{i.t}</p>
            <p className="mt-1 text-[14px] leading-relaxed text-[#6e6e73]">{i.d}</p>
          </Card>
        ))}
      </div>
      <Card className="mt-3">
        <h3 className="text-[15px] font-semibold text-[#1d1d1f]">Checks the numbers pass</h3>
        <ul className="mt-2 space-y-2">
          {r.checks.map((c) => (
            <li key={c.label} className="flex items-start gap-2.5 text-[14px] text-[#424245]">
              <span className="mt-0.5">{c.ok ? <Check /> : <Cross />}</span>
              <span>
                <span className="sr-only">{c.ok ? "Passed: " : "Failed: "}</span>
                {c.label}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <More summary="Every 10-minute block">
        <table className="w-full">
          <thead>
            <tr>
              <th className={th}>Block (ET)</th><th className={thNum}>Kept</th><th className={thNum}>Ordered</th><th className={thNum}>Orders</th>
              <th className={thNum}>Units</th><th className={thNum}>Cancelled</th><th className={thNum}>Refunded</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#f0f0f2]">
            {r.blockTable.map((b) => (
              <tr key={b.start}>
                <td className={td}>{b.start}–{b.end}</td><td className={tdNum}>{money(b.gmv, true)}</td>
                <td className={tdNum}>{money(b.orderedGmv, true)}</td><td className={tdNum}>{b.orders}</td><td className={tdNum}>{b.units}</td>
                <td className={tdNum}>{b.cancelled}</td><td className={tdNum}>{b.refunded}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className={td}>Total</td><td className={tdNum}>{money(r.total, true)}</td>
              <td className={tdNum}>{money(r.orderedTotal, true)}</td><td className={tdNum}>{num(r.orders)}</td>
              <td className={tdNum}>{num(r.blockTable.reduce((a, b) => a + b.units, 0))}</td>
              <td className={tdNum}>{r.cancelledOrders}</td><td className={tdNum}>{r.refundedOrders}</td>
            </tr>
          </tbody>
        </table>
      </More>
    </>
  );
}
