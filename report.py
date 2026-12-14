"""Builds the host note (rules over the cleaned data) and a single-file HTML dashboard."""
import html
import json

import pandas as pd


def host_note(sales, valid, by_block):
    """Return a list of short, data-driven recommendations for the host.
    Each rule is deliberately simple so the host can check it against their memory of the show."""
    s = sales.assign(block=sales["ts"].dt.floor("10min"))
    p = (s.pivot_table(index="block", columns="product_name", values="gmv", aggfunc="sum", fill_value=0)
         .reindex(by_block.index, fill_value=0))
    total = p.values.sum()
    gmv = by_block["gmv"]
    # plain 12-hour times: "8:30 PM", and "9:10–9:40 PM" for a range
    def t12(t, ampm=True):
        return f"{t.hour % 12 or 12}:{t.minute:02d}" + (f" {'AM' if t.hour < 12 else 'PM'}" if ampm else "")

    ten = pd.Timedelta("10min")
    notes = []

    def times(x):
        return "almost double" if 1.75 <= x < 2.05 else f"{x:.1f} times"

    # 1. Peak: which product over-indexed most in the peak block vs its own typical (median) block.
    peak = gmv.idxmax()
    lift = (p.loc[peak] / p.median().replace(0, float("nan"))).dropna()
    star = lift.idxmax()
    units = int(s[(s.block == peak) & (s.product_name == star)]["qty"].sum())
    notes.append(f"**Do {t12(peak)} again.** This was the best 10 minutes of the night, at ${gmv.max():,.0f}. "
                 f"{star} sold {units} units in those 10 minutes, about {lift.max():.0f} times its usual. "
                 f"It was probably on screen, so show it again around the same time.")

    # 2. Anchor product: biggest share. Suggest bringing it back only if it faded more than the stream did.
    share = p.sum() / total
    top = share.idxmax()
    second = share.drop(top).max()
    half = len(p) // 2
    faded = p[top].iloc[half:].sum() / p[top].sum() < p.iloc[half:].values.sum() / total - 0.03
    notes.append(f"**Start with {top}.** Your star product: {share.max():.0%} of all sales, "
                 f"{times(share.max() / second)} the #2 product. Open with it"
                 + (", and bring it back later in the show." if faded else "."))

    # 3. Steady seller: lowest block-to-block variation among the top half of products.
    contenders = share[share >= share.median()].index.drop(top, errors="ignore")
    cv = (p[contenders].std() / p[contenders].mean()).sort_values()
    if len(cv):
        steady = cv.index[0]
        rank = list(share.sort_values(ascending=False).index).index(steady) + 1
        notes.append(f"**Let {steady} sell itself.** It sold steadily all night with no big spikes and still came in "
                     f"#{rank}. It seems to sell without a special push, so extra screen time may be better spent on "
                     f"other products.")

    # 4. Weakest 30 minutes (after the warm-up block).
    roll = gmv.iloc[1:].rolling(3).sum().dropna()
    if len(roll):
        lo_end = roll.idxmin()
        lo_start = lo_end - pd.Timedelta("20min")
        below = round((1 - roll.min() / 3 / gmv.mean()) * 20) * 5  # to the nearest 5%
        notes.append(f"**Fill the slow patch at {t12(lo_start, False)}–{t12(lo_end + ten)}.** Sales ran about "
                     f"{below}% below average for these 30 minutes. Try a giveaway or a quick deal.")

    # 5. Cancellation outlier: at least 1.5x the median product rate and at least 5 cancellations.
    rate = valid.groupby("product_name")["status"].apply(lambda x: (x == "cancelled").mean())
    count = valid[valid.status == "cancelled"].groupby("product_name").size()
    size = valid.groupby("product_name").size()
    flag = [(n, r) for n, r in rate.items() if r >= 1.5 * rate.median() and count.get(n, 0) >= 5]
    for n, r in sorted(flag, key=lambda x: -x[1])[:1]:
        x = r / rate.median()
        notes.append(f"**Take a look at {n}.** {count[n]} of its {size[n]} orders were cancelled ({r:.0%}), "
                     f"{'about twice' if 1.8 <= x < 2.3 else f'{x:.1f} times'} the rate of other products. "
                     f"Check whether it's out of stock or the listing is confusing.")
    return notes


def md_to_html(text):
    parts = html.escape(text).split("**")
    return "".join(f"<strong>{t}</strong>" if i % 2 else t for i, t in enumerate(parts))


def dashboard(path, start, kpis, by_block, prod, log, notes):
    blocks = [{"t": t.strftime("%H:%M"), "end": (t + pd.Timedelta("10min")).strftime("%H:%M"),
               "gmv": round(float(r.gmv), 2), "orders": int(r.orders), "units": int(r.units),
               "cancelled": int(r.cancelled), "refunded": int(r.refunded)} for t, r in by_block.iterrows()]
    products = [{"name": n, "gmv": float(r.gmv), "share": float(r.share_pct), "units": int(r.units),
                 "orders": int(r.orders)} for n, r in prod.iterrows()]
    data = json.dumps({"blocks": blocks, "products": products})
    log_rows = "".join(f"<tr><td>{html.escape(str(r.rule))}</td><td class=num>{r.rows_removed}</td>"
                       f"<td class=num>{r.rows_remaining}</td><td class=muted>{html.escape(str(r.reason))}</td></tr>"
                       for r in log.itertuples())
    block_rows = "".join(f"<tr><td>{b['t']}–{b['end']}</td><td class=num>{b['orders']}</td><td class=num>{b['units']}</td>"
                         f"<td class=num>${b['gmv']:,.2f}</td><td class=num>{b['cancelled']}</td>"
                         f"<td class=num>{b['refunded']}</td></tr>" for b in blocks)
    note_items = "".join(f"<li>{md_to_html(n)}</li>" for n in notes)
    tiles = "".join(f"<div class=tile><div class=label>{k}</div><div class=value>{v}</div></div>" for k, v in kpis)

    page = TEMPLATE.replace("__TITLE__", f"Live stream report: {start:%b %d, %Y}") \
        .replace("__SUB__", f"{start:%H:%M}–{(start + pd.Timedelta(minutes=10 * len(blocks))):%H:%M} ET · "
                            f"GMV = qty × price − discount, completed orders only") \
        .replace("__TILES__", tiles).replace("__NOTES__", note_items) \
        .replace("__LOG__", log_rows).replace("__BLOCKROWS__", block_rows).replace("__DATA__", data)
    path.write_text(page, encoding="utf-8")


TEMPLATE = r"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>__TITLE__</title>
<style>
:root{--bg:#f6f6f4;--surface:#fff;--ink:#191919;--ink2:#666;--grid:#e6e6e6;--line:#ddd;
 --bar:#257de0;--peak:#0f4a96;--track:#eef3fa;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#111;--surface:#191919;--ink:#efefef;--ink2:#9c9c9c;--grid:#2c2c2c;
 --line:#333;--bar:#338ced;--peak:#84b9f3;--track:#22262c;color-scheme:dark}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);
 font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:1080px;margin:0 auto;padding:32px 20px 60px}
h1{font-size:24px;margin:0}h2{font-size:16px;margin:0 0 12px}.sub{color:var(--ink2);margin:4px 0 24px;font-size:13px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:16px}
.tile,.card{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:16px}
.label{color:var(--ink2);font-size:12px;text-transform:uppercase;letter-spacing:.04em}
.value{font-size:26px;font-weight:650;font-variant-numeric:tabular-nums;margin-top:2px}
.card{margin-bottom:16px}.grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px}
@media (max-width:800px){.grid2{grid-template-columns:1fr}}
#chart{position:relative}svg{display:block;width:100%;height:auto;overflow:visible}
svg text{fill:var(--ink2);font-size:11px}svg .peaklbl{fill:var(--ink);font-weight:650;font-size:12px}
.tip{position:absolute;pointer-events:none;background:var(--surface);border:1px solid var(--line);border-radius:8px;
 padding:8px 10px;font-size:12px;box-shadow:0 4px 14px rgba(0,0,0,.12);opacity:0;transition:opacity .1s;white-space:nowrap}
.tip b{font-size:14px}.muted{color:var(--ink2)}
.prod{display:grid;grid-template-columns:22px 1fr auto;gap:4px 10px;align-items:center;margin-bottom:12px}
.rank{color:var(--ink2);font-weight:650}.pname{font-weight:600}.pval{font-variant-numeric:tabular-nums;font-weight:600}
.track{grid-column:2/4;height:8px;background:var(--track);border-radius:4px;overflow:hidden}
.fill{height:100%;background:var(--bar);border-radius:0 4px 4px 0}
.pmeta{grid-column:2/4;color:var(--ink2);font-size:12px}
ol.notes{margin:0;padding-left:20px}ol.notes li{margin-bottom:8px}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line)}
th{color:var(--ink2);font-weight:600}.num{text-align:right;font-variant-numeric:tabular-nums}
details summary{cursor:pointer;font-weight:600}
</style></head><body><main>
<h1>__TITLE__</h1><p class=sub>__SUB__</p>
<div class=tiles>__TILES__</div>
<section class=card><h2>GMV per 10-minute block</h2><div id=chart><div class=tip id=tip></div></div>
<details style="margin-top:10px"><summary class=muted>Table view</summary>
<table><tr><th>Block (ET)</th><th class=num>Orders</th><th class=num>Units</th><th class=num>GMV</th>
<th class=num>Cancelled</th><th class=num>Refunded</th></tr>__BLOCKROWS__</table></details></section>
<div class=grid2>
<section class=card><h2>Products by GMV</h2><div id=products></div></section>
<section class=card><h2>Note to the host: what to push next</h2><ol class=notes>__NOTES__</ol>
<p class=muted style="font-size:12px;margin:10px 0 0">Generated from this stream's orders by report.py. Each line is a simple rule, so check it against the run-of-show.</p></section>
</div>
<section class=card><details><summary>Cleaning log: every raw row accounted for</summary>
<table><tr><th>Rule</th><th class=num>Removed</th><th class=num>Remaining</th><th>Why</th></tr>__LOG__</table></details></section>
</main>
<script>
const D=__DATA__, B=D.blocks, money=v=>"$"+v.toLocaleString("en-US",{maximumFractionDigits:0});
(function(){
 const W=1000,H=360,m={t:28,r:8,b:30,l:52},iw=W-m.l-m.r,ih=H-m.t-m.b;
 const max=Math.max(...B.map(b=>b.gmv))*1.1, step=Math.pow(10,Math.floor(Math.log10(max)))/2;
 const tick=max/step>8?step*2:step, peak=B.reduce((a,b,i)=>b.gmv>B[a].gmv?i:a,0);
 const bw=iw/B.length, y=v=>m.t+ih-v/max*ih, ns="http://www.w3.org/2000/svg";
 const svg=document.createElementNS(ns,"svg"); svg.setAttribute("viewBox",`0 0 ${W} ${H}`);
 svg.setAttribute("role","img"); svg.setAttribute("aria-label","Bar chart of GMV per 10-minute block");
 const el=(t,a,txt)=>{const e=document.createElementNS(ns,t);for(const k in a)e.setAttribute(k,a[k]);if(txt!=null)e.textContent=txt;svg.appendChild(e);return e};
 for(let v=0;v<=max;v+=tick){el("line",{x1:m.l,x2:W-m.r,y1:y(v),y2:y(v),stroke:"var(--grid)"});
  el("text",{x:m.l-8,y:y(v)+4,"text-anchor":"end"},money(v))}
 const tip=document.getElementById("tip"), box=document.getElementById("chart");
 B.forEach((b,i)=>{const x=m.l+i*bw+1, w=bw-2, h=ih-(y(b.gmv)-m.t), r=Math.min(4,w/2);
  el("path",{d:`M${x},${m.t+ih}V${y(b.gmv)+r}q0,-${r} ${r},-${r}h${w-2*r}q${r},0 ${r},${r}V${m.t+ih}Z`,
   fill:i===peak?"var(--peak)":"var(--bar)"});
  if(i%(B.length>24?3:1)===0)el("text",{x:x+w/2,y:H-10,"text-anchor":"middle"},b.t);
  const hit=el("rect",{x:m.l+i*bw,y:m.t,width:bw,height:ih,fill:"transparent"});
  hit.addEventListener("mousemove",e=>{const r=box.getBoundingClientRect();
   tip.innerHTML=`<div class=muted>${b.t}–${b.end} ET</div><b>${money(b.gmv)}</b><div>${b.orders} orders · ${b.units} units</div><div class=muted>${b.cancelled} cancelled · ${b.refunded} refunded</div>`;
   let lx=e.clientX-r.left+14; if(lx+170>r.width)lx-=190; tip.style.left=lx+"px"; tip.style.top=(e.clientY-r.top-20)+"px"; tip.style.opacity=1});
  hit.addEventListener("mouseleave",()=>tip.style.opacity=0)});
 el("line",{x1:m.l,x2:W-m.r,y1:m.t+ih,y2:m.t+ih,stroke:"var(--ink2)","stroke-width":1});
 el("text",{x:m.l+peak*bw+bw/2,y:y(B[peak].gmv)-8,"text-anchor":"middle",class:"peaklbl"},"Peak "+money(B[peak].gmv));
 box.appendChild(svg);
})();
(function(){
 const P=D.products, top=P[0].gmv, root=document.getElementById("products");
 root.innerHTML=P.map((p,i)=>`<div class=prod><span class=rank>${i+1}</span><span class=pname>${p.name}</span>
  <span class=pval>${money(p.gmv)}</span><div class=track><div class=fill style="width:${p.gmv/top*100}%"></div></div>
  <span class=pmeta>${p.share}% of GMV · ${p.units} units · ${p.orders} orders</span></div>`).join("");
})();
</script></body></html>"""
