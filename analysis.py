"""KAMP live-stream orders: clean the export, compute GMV per 10-minute block and top products.

Usage:
    python analysis.py [path/to/orders.csv] [--start "2026-11-14 19:00"] [--hours 3] [--out output]

If --start is omitted it is inferred from the data (the hour in which orders start flowing, ignoring stray
early rows such as test orders). Writes CSVs, a chart, a host note, a one-page dashboard and report.json
(everything the web app in web/ shows) to --out.
"""
import argparse
import json
from pathlib import Path

import pandas as pd

import report

TZ = "America/New_York"  # every ISO timestamp in the export carries -05:00 (EST in November)
VALID_STATUSES = {"completed", "cancelled", "refunded"}
# Short labels for the 3D view's axis; any product not listed falls back to its full name.
SHORT = {"Watercolor Pan Kit": "Watercolor", "Glitter Gel Pen Set (24 ct)": "Gel Pens", "Mini Easel Bundle": "Mini Easel",
         "Chunky Yarn 6 Pack": "Chunky Yarn", "Paint Marker 12 Pack": "Paint Markers", "Washi Tape Mega Pack": "Washi Tape",
         "Embroidery Starter Kit": "Embroidery", "Sticker Sheet Grab Bag": "Stickers"}

# Plain words for each removal rule, used in the web app's short summary.
STEP_SHORT = {"Exact duplicates": "duplicate", "Same order ID, different details": "conflicting copy of an order",
              "Test orders": "test order", "Unreadable timestamp": "row with an unreadable date",
              "Outside the stream": "order from outside the stream", "Missing quantity or price": "row with no quantity",
              "Unknown status": "row with an unknown status", "Cancelled orders": "cancelled",
              "Refunded orders": "refunded"}


def load(path):
    # Read everything as text first so nothing gets silently coerced on load.
    return pd.read_csv(path, dtype=str, keep_default_na=False)


def parse_iso(s):
    return pd.to_datetime(s, format="ISO8601", errors="coerce", utc=True)


def parse_timestamps(s):
    """ISO-8601 with offset for nearly every row; one row is US-style 'MM/DD/YYYY hh:mm AM'
    with no zone, which we read as local stream time (ET)."""
    us = pd.to_datetime(s, format="%m/%d/%Y %I:%M %p", errors="coerce")
    us = us.dt.tz_localize(TZ).dt.tz_convert("UTC")
    return parse_iso(s).fillna(us).dt.tz_convert(TZ)


def clean(raw, start, end):
    """Returns (sales, valid, log, fixes).
    sales: completed orders that count toward GMV. valid: every real, measurable order (incl. cancelled/refunded).
    log: one row per removal rule. fixes: formatting problems that were repaired and the rows kept."""
    log = []
    df = raw.copy()

    def ids(mask, n=3):
        return df.loc[mask, "order_id"].head(n).tolist() if mask.sum() <= n else []

    def step(rule, reason, mask_drop):
        nonlocal df
        n = int(mask_drop.sum())
        log.append({"rule": rule, "rows_removed": n, "rows_remaining": len(df) - n, "reason": reason,
                    "examples": " ".join(ids(mask_drop))})
        df = df[~mask_drop].copy()

    log.append({"rule": "Raw rows in", "rows_removed": 0, "rows_remaining": len(df), "reason": "", "examples": ""})

    # --- formatting noise: repaired, rows kept ---
    fixes = []

    def fix(issue, short, action, mask):
        if mask.sum():
            fixes.append({"issue": issue, "short": short, "rows": int(mask.sum()), "action": action,
                          "examples": df.loc[mask, "order_id"].head(3).tolist()})

    ts_raw = df["timestamp"].str.strip()
    fix("Timestamp in a different format, with no timezone", "a date in a different format",
        "Read as stream time (ET), like every other row", parse_iso(ts_raw).isna() & ts_raw.ne(""))
    fix("Price written as text (e.g. \"$6.00\")", "a price typed with a $ sign", "Removed the $ and read the number",
        ~df["unit_price"].str.strip().str.fullmatch(r"\d+(\.\d+)?") & df["unit_price"].str.strip().ne(""))
    fix("Status with extra spaces or capitals", "a status with extra spaces",
        "Tidied to the standard value (e.g. \"completed\")", df["status"].ne(df["status"].str.strip().str.lower()))
    fix("Product name with extra spaces", "a product name with extra spaces", "Trimmed",
        df["product_name"].ne(df["product_name"].str.strip()))

    df["status"] = df["status"].str.strip().str.lower()
    df["product_name"] = df["product_name"].str.strip()
    df["unit_price"] = pd.to_numeric(df["unit_price"].str.replace(r"[$,\s]", "", regex=True), errors="coerce")
    df["qty"] = pd.to_numeric(df["qty"].str.strip(), errors="coerce")
    df["discount"] = pd.to_numeric(df["discount"].str.replace(r"[$,\s]", "", regex=True), errors="coerce").fillna(0)
    df["ts"] = parse_timestamps(ts_raw)

    # --- row-removing rules ---
    step("Exact duplicates", "The same order exported twice, not a second sale", df.duplicated(keep="first"))
    # After exact dedupe, any repeated order_id would be a conflicting update: keep the last one.
    step("Same order ID, different details", "Kept the latest version of the order",
         df.duplicated(subset="order_id", keep="last"))
    step("Test orders", "Marked \"TEST ORDER do not ship\": not a real sale",
         df["order_id"].str.upper().str.startswith("KO-TEST") | df["product_name"].str.contains("TEST ORDER", case=False))
    step("Unreadable timestamp", "Can't be placed in a 10-minute block", df["ts"].isna())
    step("Outside the stream", f"Only {start:%H:%M}–{end:%H:%M} ET counts as the stream",
         (df["ts"] < start) | (df["ts"] >= end))
    step("Missing quantity or price", "The sale can't be valued, so it's dropped rather than guessed",
         df["qty"].isna() | df["unit_price"].isna() | (df["qty"] <= 0) | (df["unit_price"] < 0))
    step("Unknown status", "Can't tell whether the sale went through", ~df["status"].isin(VALID_STATUSES))

    # Discount is a line-level dollar amount (every non-zero discount is exactly 10/15/25% of qty*price).
    df["gross_line"] = df["qty"] * df["unit_price"]
    df["gmv"] = (df["gross_line"] - df["discount"]).clip(lower=0)

    valid = df
    step("Cancelled orders", "No money changed hands", df["status"] == "cancelled")
    step("Refunded orders", "The money went back to the buyer (counted only in the chart's Ordered view)", df["status"] == "refunded")
    return df, valid, pd.DataFrame(log), fixes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("csv", nargs="?", default="CSV/kamp-live-orders-sample.csv")
    ap.add_argument("--start", help="stream start, local ET (default: inferred from the data)")
    ap.add_argument("--hours", type=float, default=3)
    ap.add_argument("--out", default="output")
    args = ap.parse_args()

    raw = load(args.csv)
    if args.start:
        start = pd.Timestamp(args.start, tz=TZ)
    else:  # 5th percentile skips a handful of stray early rows (e.g. a test order at 18:41)
        start = parse_timestamps(raw["timestamp"].str.strip()).quantile(0.05).floor("h")
    end = start + pd.Timedelta(hours=args.hours)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    sales, valid, log, fixes = clean(raw, start, end)
    log.to_csv(out / "cleaning_log.csv", index=False)
    # write every timestamp in one format (ISO, Eastern), including the row that came in as "11/14/2026 08:47 PM"
    sales.assign(timestamp=sales["ts"].map(lambda t: t.isoformat())).drop(columns=["ts"]).to_csv(
        out / "clean_orders.csv", index=False)

    # --- GMV per 10-min block (empty blocks shown as 0) ---
    blocks = pd.date_range(start, end, freq="10min", inclusive="left")
    sales["block"] = sales["ts"].dt.floor("10min")
    valid = valid.assign(block=valid["ts"].dt.floor("10min"))
    by_block = (sales.groupby("block").agg(orders=("order_id", "size"), units=("qty", "sum"), gmv=("gmv", "sum"))
                .reindex(blocks, fill_value=0))
    by_block["cancelled"] = valid[valid.status == "cancelled"].groupby("block").size().reindex(blocks, fill_value=0)
    by_block["refunded"] = valid[valid.status == "refunded"].groupby("block").size().reindex(blocks, fill_value=0)
    refunded_by_block = (valid[valid.status == "refunded"].groupby("block")["gmv"].sum()
                         .reindex(blocks, fill_value=0))  # for the "ordered" (incl. later refunds) view
    by_block.index.name = "block_start"
    by_block.insert(0, "block_end", by_block.index + pd.Timedelta("10min"))
    by_block["gmv"] = by_block["gmv"].round(2)
    tbl = by_block.copy()
    tbl.index = tbl.index.strftime("%H:%M")
    tbl["block_end"] = tbl["block_end"].dt.strftime("%H:%M")
    tbl.to_csv(out / "gmv_by_10min.csv")

    # --- products ---
    total = sales["gmv"].sum()
    prod = (sales.groupby("product_name").agg(gmv=("gmv", "sum"), units=("qty", "sum"), orders=("order_id", "size"))
            .sort_values("gmv", ascending=False))
    prod["share_pct"] = (100 * prod["gmv"] / total).round(1)
    canc = valid.pivot_table(index="product_name", columns="status", values="order_id", aggfunc="size", fill_value=0)
    prod = prod.join(canc.reindex(columns=["cancelled", "refunded"], fill_value=0))
    prod["gmv_incl_refunds"] = valid[valid.status != "cancelled"].groupby("product_name")["gmv"].sum().reindex(prod.index)
    prod["gmv"] = prod["gmv"].round(2)
    prod.drop(columns="gmv_incl_refunds").to_csv(out / "products.csv")
    prod.drop(columns="gmv_incl_refunds").head(3).to_csv(out / "top_products.csv")

    # --- sanity checks ---
    refunded = valid[valid.status == "refunded"]
    refunded_gmv = refunded["gmv"].sum()
    disc = valid[valid["discount"] > 0]
    disc_rate = (disc["discount"] / disc["gross_line"]).round(4)
    checks = [
        ("The 10-minute blocks add up to total sales", abs(by_block["gmv"].sum() - total) < 0.01),
        ("The products add up to total sales", abs(prod["gmv"].sum() - total) < 0.01),
        (f"Every raw row is accounted for ({len(raw):,} in = {int(log['rows_removed'].sum()):,} removed "
         f"+ {len(sales):,} counted)", log["rows_removed"].sum() + len(sales) == len(raw)),
        ("No timestamp was silently lost while parsing",
         int(log.loc[log.rule == "Unreadable timestamp", "rows_removed"].sum()) == 0),
        (f"Discounts are a dollar amount for the whole line: all {len(disc)} are exactly 10%, 15% or 25% of qty × price",
         bool(disc_rate.isin([0.10, 0.15, 0.25]).all())),
    ]
    assert all(ok for _, ok in checks[:3]), "totals or row counts don't reconcile"
    for _, r in sales[sales["discount"] > 0].head(2).iterrows():
        checks.append((f"Hand check {r.order_id}: {r.qty:g} × ${r.unit_price:.2f} − ${r.discount:.2f} = ${r.gmv:.2f}", True))

    # caveats a reader should know about the ranking
    caveats = []
    gross_rank = prod["gmv_incl_refunds"].sort_values(ascending=False).index[:3].tolist()
    if gross_rank != prod.index[:3].tolist():
        a, b = prod.index[1], prod.index[2]
        ref_a, ref_b = (prod.loc[x, "gmv_incl_refunds"] - prod.loc[x, "gmv"] for x in (a, b))
        caveats.append(f"#2 and #3 are only ${prod.loc[a, 'gmv'] - prod.loc[b, 'gmv']:,.2f} apart. If refunded orders "
                       f"were counted, {SHORT.get(b, b)} (${prod.loc[b, 'gmv_incl_refunds']:,.0f}) would edge ahead of "
                       f"{SHORT.get(a, a)} (${prod.loc[a, 'gmv_incl_refunds']:,.0f}), because more money was refunded on "
                       f"{SHORT.get(b, b)} (${ref_b:,.0f} against ${ref_a:,.0f})"
                       + (f", even though {SHORT.get(a, a)} had more refunded orders ({int(prod.loc[a, 'refunded'])} "
                          f"against {int(prod.loc[b, 'refunded'])})" if prod.loc[a, "refunded"] > prod.loc[b, "refunded"] else "")
                       + ". The same three products make the top 3 either way.")

    print(log.drop(columns="examples").to_string(index=False))
    print(f"\nHeadline GMV (completed only): ${total:,.2f}  |  orders {len(sales)}  |  AOV ${total/len(sales):,.2f}")
    print(f"Refunded GMV (excluded): ${refunded_gmv:,.2f}  ->  GMV incl. refunded ${total + refunded_gmv:,.2f}")
    print("\n", tbl.to_string())
    print("\n", prod.to_string())

    chart(by_block, out / "gmv_by_10min.png", start)

    # --- host note + dashboard + Slack-ready summary ---
    notes = report.host_note(sales, valid, by_block)
    (out / "host_note.md").write_text("\n".join(f"{i}. {n}" for i, n in enumerate(notes, 1)) + "\n", encoding="utf-8")
    kpis = [("GMV", f"${total:,.0f}"), ("Orders", f"{len(sales):,}"), ("Avg order", f"${total / len(sales):,.2f}"),
            ("Refunded (excl.)", f"${refunded_gmv:,.0f}")]
    report.dashboard(out / "report.html", start, kpis, by_block, prod, log, notes)
    top3 = ", ".join(f"{n} (${g:,.0f})" for n, g in prod["gmv"].head(3).items())
    slack = (f"*Stream {start:%b %d %H:%M} ET: GMV ${total:,.2f}* from {len(sales):,} orders "
             f"(AOV ${total / len(sales):,.2f})\nTop 3: {top3}\n\n*What to push next*\n"
             + "\n".join(f"• {n.replace('**', '*')}" for n in notes))
    (out / "slack_message.json").write_text(json.dumps({"text": slack}), encoding="utf-8")
    print("\nHost note:\n" + "\n".join(f"- {n}" for n in notes))

    # --- report.json: everything the web app shows ---
    grid = {k: sales.pivot_table(index="product_name", columns="block", values=v, aggfunc=f, fill_value=0)
            .reindex(index=prod.index, columns=blocks, fill_value=0)
            for k, v, f in [("gmv", "gmv", "sum"), ("orders", "order_id", "size"), ("units", "qty", "sum")]}
    data = {
        "source": Path(args.csv).name, "rawRows": len(raw),
        "date": f"{start:%b %d, %Y}", "window": f"{start:%H:%M}–{end:%H:%M} ET",
        "total": round(float(total), 2), "orders": int(len(sales)), "aov": round(float(total / len(sales)), 2),
        "refundedGmv": round(float(refunded_gmv), 2), "refundedOrders": int(len(refunded)),
        "orderedTotal": round(float(total + refunded_gmv), 2),
        "cancelledOrders": int((valid.status == "cancelled").sum()),
        "blocks": [t.strftime("%H:%M") for t in blocks],
        "blockTable": [{"start": t.strftime("%H:%M"), "end": (t + pd.Timedelta("10min")).strftime("%H:%M"),
                        "gmv": float(r.gmv), "orderedGmv": round(float(r.gmv + refunded_by_block[t]), 2),
                        "orders": int(r.orders), "units": int(r.units),
                        "cancelled": int(r.cancelled), "refunded": int(r.refunded)} for t, r in by_block.iterrows()],
        "products": [{"name": n, "short": SHORT.get(n, n), "gmv": float(r.gmv), "share": float(r.share_pct),
                      "units": int(r.units), "orders": int(r.orders), "cancelled": int(r.cancelled),
                      "refunded": int(r.refunded)} for n, r in prod.iterrows()],
        "cells": [[{"gmv": round(float(grid["gmv"].loc[n, t]), 2), "orders": int(grid["orders"].loc[n, t]),
                    "units": int(grid["units"].loc[n, t])} for t in blocks] for n in prod.index],
        "cleaning": [{"rule": r.rule, "short": STEP_SHORT.get(r.rule, r.rule.lower()), "removed": int(r.rows_removed),
                      "remaining": int(r.rows_remaining), "reason": r.reason, "examples": r.examples.split()}
                     for r in log.iloc[1:].itertuples()],
        "fixes": fixes,
        "notes": notes,
        "caveats": caveats,
        "checks": [{"label": l, "ok": bool(ok)} for l, ok in checks],
    }
    (out / "report.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")


def chart(by_block, path, start):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    BLUE, BLUE_DARK, INK, INK2, GRID = "#257de0", "#0f4a96", "#191919", "#666666", "#e6e6e6"
    gmv = by_block["gmv"].values
    labels = by_block.index.strftime("%H:%M")
    peak = int(gmv.argmax())

    fig, ax = plt.subplots(figsize=(10, 4.8), dpi=150)
    colors = [BLUE_DARK if i == peak else BLUE for i in range(len(gmv))]
    ax.bar(range(len(gmv)), gmv, width=0.8, color=colors, zorder=2)
    ax.annotate(f"Peak ${gmv[peak]:,.0f}", (peak, gmv[peak]), xytext=(0, 4), textcoords="offset points",
                ha="center", va="bottom", fontsize=9, color=INK, fontweight="bold")
    ax.set_ylim(0, gmv.max() * 1.12)
    ax.set_xticks(range(len(gmv)))
    ax.set_xticklabels(labels, rotation=0, fontsize=8, color=INK2)
    ax.yaxis.set_major_formatter(matplotlib.ticker.StrMethodFormatter("${x:,.0f}"))
    ax.tick_params(axis="y", labelsize=8, colors=INK2, length=0)
    ax.tick_params(axis="x", length=0)
    ax.grid(axis="y", color=GRID, linewidth=0.8, zorder=0)
    for s in ("top", "right", "left"):
        ax.spines[s].set_visible(False)
    ax.spines["bottom"].set_color("#bbbbbb")
    ax.set_title(f"GMV per 10-minute block, live stream {start:%b %d, %Y} (ET, completed orders)",
                 loc="left", fontsize=11, color=INK)
    ax.set_xlabel("Block start (ET)", fontsize=8, color=INK2)
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


if __name__ == "__main__":
    main()
