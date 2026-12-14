# KAMP Live: how the Nov 14 stream sold

This project looks at the orders from one 3-hour live stream. It answers three questions: how much sold in every 10 minutes, which products sold best, and how the messy export was cleaned.

**The full report is a small web app.** It has the 10-minute chart (switch between sales kept and everything ordered), the top products, tips for the next stream, and every cleaning decision with the reason for it.

![The report web app](output/app_preview.png)

## At a glance

- **$42,124 in sales** from 1,800 completed orders
- **Best 10 minutes:** 8:30–8:40 PM (Eastern), with $3,214 in sales
- **Top 3 products:** Watercolor Pan Kit ($12,142), Glitter Gel Pen Set ($6,299) and Mini Easel Bundle ($6,287). The last two are nearly tied.

"Sales" here means GMV: quantity × price − discount, counting completed orders only. Refunded and cancelled orders are left out, so this is the money the brand kept.

The app also shows **ordered sales: $44,707**, which counts orders that were refunded later. It's shown for each 10-minute block too, because a refund days later doesn't mean the host's pitch failed. 8:30–8:40 PM is still the best 10 minutes either way. Cancelled orders are left out of both numbers.

## Open the report

```bash
pip install -r requirements.txt
python analysis.py
cd web && npm install && npm run dev
```

Then open the link it prints (usually http://localhost:5173).

## The messy rows, in short

The export has 2,002 rows, and 1,800 of them are real sales. The rest were cancelled (111), refunded (88), or not real orders: a duplicate, a test order, and one row with no quantity.

Three more rows just had odd formatting: a date in a different format, a price written as "$6.00", and a status with extra spaces. Those were fixed and kept. The app's **Cleaning** section lists every one, with the reason.

## What's in here

| | |
|---|---|
| `CSV/` | The raw order export |
| `analysis.py` | Cleans the data and works out every number |
| `report.py` | Writes the tips for the host (and a one-file HTML version of the report) |
| `web/` | The report web app |
| `output/` | The results as CSVs, a chart image, and `report.json`, which the web app reads |
| `.github/workflows/` | Reruns the analysis whenever a new export is pushed |

## After the next stream

Run `python analysis.py path/to/new-export.csv` and the app shows the new stream. The start time is detected from the data, so there's nothing to set. You can also push the file into `CSV/`, and a GitHub Action runs the analysis for you. If a Slack webhook is set up, it also posts a summary to Slack.

## AI disclosure

**What AI wrote:** Claude Code wrote all the code: the data cleaning, the 10-minute and product calculations, the host tips, the GitHub Action and the web app. It also drafted the cleaning rules and this README.

**What I did:** I set the plan and priorities, chose what to build (a web app with a bar chart that switches between sales kept and everything ordered) and which UI components to use, and decided how the results should be presented.

**What I checked or fixed:** I tested the app myself and caught the first version of the page was too cluttered to understand. 
<!-- TODO: after spot-checking the raw CSV yourself (e.g. 111 cancelled orders; KO-10012 = 2 × $9.00 − $1.80 = $16.20), add a sentence here saying what you checked. -->

The code also checks itself: the 10-minute blocks and the products both add up to the total, and every one of the 2,002 rows is accounted for.
