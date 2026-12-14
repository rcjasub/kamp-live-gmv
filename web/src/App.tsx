import { Cleaning, Method, Products, money, num } from "@/components/report";
import StreamSkyline from "@/components/ui/stream-skyline";
import r from "@/data/report.json";

/** "20:30" -> "8:30 PM" */
export const t12 = (hhmm: string, suffix = true) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")}${suffix ? (h < 12 ? " AM" : " PM") : ""}`;
};

const peak = r.blockTable.reduce((a, b) => (b.gmv > a.gmv ? b : a));
const [winStart, winEnd] = [r.blockTable[0].start, r.blockTable[r.blockTable.length - 1].end];
/** "1 row with no quantity" / "2 rows with no quantity" / "2 test orders" */
const plural = (n: number, phrase: string) => {
  if (n === 1) return `1 ${phrase}`;
  const m = phrase.match(/^(.*?)(\s(?:with|from)\s.*)$/);
  return m ? `${n} ${m[1]}s${m[2]}` : `${n} ${phrase}s`;
};

/** "1 duplicate, 1 test order and 1 row with no quantity" */
const listOf = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

export default function App() {
  const step = (rule: string) => r.cleaning.find((c) => c.rule === rule)?.removed ?? 0;
  const broken = r.cleaning.filter((c) => c.removed > 0 && !["Cancelled orders", "Refunded orders"].includes(c.rule));
  const brokenCount = broken.reduce((a, c) => a + c.removed, 0);
  const fixedCount = r.fixes.reduce((a, f) => a + f.rows, 0);

  return (
    <div className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f]">
      <main className="mx-auto flex w-full max-w-[980px] flex-col gap-12 px-4 pb-16 pt-12 sm:px-6">
        {/* ------------------------------------------------ the three answers */}
        <header>
          <p className="text-[14px] text-[#6e6e73]">
            KAMP Live · {r.date} · {t12(winStart, false)}–{t12(winEnd)} (Eastern)
          </p>
          <h1 className="mt-1 text-[34px] font-semibold tracking-tight sm:text-[42px]">Live stream results</h1>
          <p className="mt-2 text-[17px] text-[#6e6e73]">What the stream sold, in three answers.</p>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <Answer n={1} label="Total sales">
              <Big>{money(r.total)}</Big>
              <Small>from {num(r.orders)} orders</Small>
            </Answer>
            <Answer n={2} label="Best 10 minutes">
              <Big>
                {t12(peak.start, false)}–{t12(peak.end)}
              </Big>
              <Small>{money(peak.gmv)} in sales</Small>
            </Answer>
            <Answer n={3} label="Top 3 products">
              <ol className="mt-1 space-y-1">
                {r.products.slice(0, 3).map((p, i) => (
                  <li key={p.name} className="flex items-baseline justify-between gap-3 text-[15px]">
                    <span className="truncate">
                      <span className="text-[#86868b]">{i + 1}.</span> {p.name}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">{money(p.gmv)}</span>
                  </li>
                ))}
              </ol>
            </Answer>
          </div>
        </header>

        {/* ------------------------------------------------ the chart */}
        <StreamSkyline
          title="Sales every 10 minutes"
          subtitle="Point at a bar to see that time. Switch to 3D and drag to spin it."
          rows={[{ short: "All products", name: "All products" }]}
          cols={r.blocks}
          cells={[r.blockTable.map((b) => ({ gmv: b.gmv, orders: b.orders, units: b.units }))]}
        />

        {/* ------------------------------------------------ cleaning, in four lines */}
        <section>
          <H2>How the data was cleaned</H2>
          <p className="mt-1 text-[16px] text-[#6e6e73]">
            The file had {num(r.rawRows)} rows. {num(r.orders)} were real sales, and only those were counted.
          </p>
          <ul className="mt-4 divide-y divide-[#f0f0f2] rounded-[20px] bg-white px-5 shadow-[0_0_0_1px_rgba(0,0,0,.05)]">
            <Line n={step("Cancelled orders")} what="cancelled orders removed" why="no money was paid" />
            <Line n={step("Refunded orders")} what="refunded orders removed" why="the money was given back" />
            {brokenCount > 0 && (
              <Line
                n={brokenCount}
                what="broken rows removed"
                why={listOf(broken.map((c) => plural(c.removed, c.short)))}
              />
            )}
            {fixedCount > 0 && (
              <Line
                n={fixedCount}
                what="rows with typos, fixed and kept"
                why={listOf(r.fixes.map((f) => f.short))}
              />
            )}
          </ul>
        </section>

        {/* ------------------------------------------------ tips */}
        <section>
          <H2>Tips for the next stream</H2>
          <ol className="mt-4 space-y-2">
            {r.notes.map((n, i) => {
              const [, head = n, rest = ""] = n.match(/^\*\*(.+?)\*\*\s*(.*)$/) ?? [];
              return (
                <li key={i} className="flex gap-3 rounded-[16px] bg-white px-5 py-3.5 shadow-[0_0_0_1px_rgba(0,0,0,.05)]">
                  <span className="text-[15px] font-semibold text-[#257de0]">{i + 1}</span>
                  <div>
                    <p className="text-[15px] font-semibold">{head}</p>
                    {rest && <p className="mt-0.5 text-[13.5px] leading-relaxed text-[#6e6e73]">{rest.replace(/\*\*/g, "")}</p>}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        {/* ------------------------------------------------ everything else, folded away */}
        <details className="group rounded-[20px] bg-white shadow-[0_0_0_1px_rgba(0,0,0,.05)]">
          <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-[16px] font-semibold [&::-webkit-details-marker]:hidden">
            See all the details
            <span className="text-[#86868b] transition-transform group-open:rotate-90">›</span>
          </summary>
          <div className="space-y-10 border-t border-[#f0f0f2] bg-[#f5f5f7] px-4 py-6 sm:px-5">
            <Detail title="Every product">
              <Products r={r} cards={false} />
            </Detail>
            <Detail title="Every cleaning step, with order IDs">
              <Cleaning r={r} />
            </Detail>
            <Detail title="How the numbers work, and the checks they pass">
              <Method r={r} />
            </Detail>
          </div>
        </details>

        <footer className="text-[12.5px] text-[#86868b]">
          "Sales" here means GMV: quantity × price − discount, for completed orders. Built from {r.source} by analysis.py.
        </footer>
      </main>
    </div>
  );
}

const H2 = ({ children }: { children: React.ReactNode }) => (
  <h2 className="text-[24px] font-semibold tracking-tight sm:text-[28px]">{children}</h2>
);
const Big = ({ children }: { children: React.ReactNode }) => (
  <p className="mt-1 text-[30px] font-semibold tabular-nums tracking-tight">{children}</p>
);
const Small = ({ children }: { children: React.ReactNode }) => <p className="text-[14px] text-[#6e6e73]">{children}</p>;

function Answer({ n, label, children }: { n: number; label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[20px] bg-white p-5 shadow-[0_0_0_1px_rgba(0,0,0,.05)]">
      <p className="text-[13px] font-medium text-[#257de0]">
        {n} · {label}
      </p>
      {children}
    </div>
  );
}

function Line({ n, what, why }: { n: number; what: string; why: string }) {
  return (
    <li className="py-3.5 text-[15px]">
      <span className="font-semibold tabular-nums">{num(n)}</span> {what}
      <span className="text-[#6e6e73]"> · {why}</span>
    </li>
  );
}

function Detail({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-3 text-[18px] font-semibold">{title}</h3>
      {children}
    </div>
  );
}
