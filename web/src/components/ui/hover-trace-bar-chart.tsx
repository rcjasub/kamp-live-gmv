"use client";

import {
  Bar,
  BarChart,
  Rectangle,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
  type CartesianViewBox,
} from "recharts";
import {
  type ChartConfig,
  ChartContainer,
} from "@/components/ui/hover-trace-bar-chart-utils/recharts-chart";
import { useMotionValueEvent, useSpring } from "motion/react";
import NumberFlow, { type Format } from "@number-flow/react";
import * as React from "react";

const CHART_MARGIN = 38;

export type HoverTraceDatum = {
  /** the category on the x axis (a month, a time block...) */
  label: string;
  value: number;
  /** optional line shown under the category in the header, e.g. "151 orders · 210 units" */
  detail?: string;
};

export type HoverTraceBarChartProps = {
  data?: HoverTraceDatum[];
  /** small mono caption above the big number */
  valueCaption?: string;
  /** small mono caption above the category */
  categoryCaption?: string;
  /** how the category reads in the header (default: as is) */
  formatCategory?: (d: HoverTraceDatum, index: number) => string;
  /** x-axis tick text (default: first three characters, e.g. "Jan") */
  tickFormatter?: (label: string) => string;
  /** show every nth tick (0 = all) */
  tickInterval?: number | "preserveStartEnd";
  colors?: { light: string[]; dark: string[] };
  /** the big number's and the trace label's number format */
  format?: Format;
  /** fix the top of the scale, so two datasets can be compared bar for bar */
  yMax?: number;
  className?: string;
};

const demoData: HoverTraceDatum[] = [
  { label: "January", value: 342 },
  { label: "February", value: 676 },
  { label: "March", value: 512 },
  { label: "April", value: 629 },
  { label: "May", value: 458 },
  { label: "June", value: 781 },
  { label: "July", value: 394 },
  { label: "August", value: 924 },
  { label: "September", value: 647 },
  { label: "October", value: 532 },
  { label: "November", value: 803 },
  { label: "December", value: 271 },
  { label: "January", value: 342 },
  { label: "February", value: 876 },
  { label: "March", value: 512 },
  { label: "April", value: 629 },
];

const CURRENCY: Format = {
  style: "currency",
  currency: "USD",
  currencyDisplay: "narrowSymbol",
  maximumFractionDigits: 0,
};

/**
 * Bar chart that traces the bar under the pointer: the big number springs to its value and a dashed line slides to
 * its height. With nothing hovered it rests on the largest bar.
 */
export function EvilHoverTraceBarChart({
  data = demoData,
  valueCaption = "[desktop] Value",
  categoryCaption = "[month]",
  formatCategory = (d) => d.label,
  tickFormatter = (value: string) => value.slice(0, 3),
  tickInterval = "preserveStartEnd",
  colors = { light: ["#18181b"], dark: ["#fafafa"] },
  format = CURRENCY,
  yMax,
  className = "",
}: HoverTraceBarChartProps) {
  const chartConfig = React.useMemo(
    () => ({ value: { label: valueCaption, colors } }) satisfies ChartConfig,
    [valueCaption, colors],
  );
  const [activeIndex, setActiveIndex] = React.useState<number | null>(null);

  const maxData = React.useMemo(
    () =>
      data.reduce(
        (max, item, index) => (item.value > max.value ? { index, value: item.value } : max),
        { index: 0, value: data[0]?.value ?? 0 },
      ),
    [data],
  );

  const selectedIndex = activeIndex != null && data[activeIndex] ? activeIndex : maxData.index;
  const selected = data[selectedIndex];

  const valueSpring = useSpring(selected?.value ?? 0, { stiffness: 110, damping: 20 });
  const [springValue, setSpringValue] = React.useState(selected?.value ?? 0);

  const handleBarHover = React.useCallback(
    (index: number) => {
      setActiveIndex(index);
      valueSpring.set(data[index]?.value ?? maxData.value);
    },
    [data, maxData.value, valueSpring],
  );

  useMotionValueEvent(valueSpring, "change", (latest) => setSpringValue(Math.round(latest)));

  const fmt = React.useMemo(() => new Intl.NumberFormat("en-US", format as Intl.NumberFormatOptions), [format]);
  if (!selected) return null;

  return (
    <div className={`flex h-full flex-col p-4 ${className}`}>
      <div className="mb-4 flex items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="font-mono text-xs text-muted-foreground">{valueCaption}</p>
          <p className="font-mono text-3xl tracking-tighter text-primary">
            <NumberFlow value={selected.value} format={format} locales="en-US" />
          </p>
        </div>

        <div className="space-y-1 text-right">
          <p className="font-mono text-[10px] text-muted-foreground">{categoryCaption}</p>
          <p className="font-mono text-xs text-primary">{formatCategory(selected, selectedIndex)}</p>
          {selected.detail && <p className="font-mono text-[10px] text-muted-foreground">{selected.detail}</p>}
        </div>
      </div>

      <ChartContainer config={chartConfig}>
        <BarChart
          accessibilityLayer
          data={data}
          margin={{ left: CHART_MARGIN }}
          onMouseMove={(state) => {
            if (state?.activeTooltipIndex != null) handleBarHover(Number(state.activeTooltipIndex));
          }}
          onMouseLeave={() => {
            setActiveIndex(null);
            valueSpring.set(maxData.value);
          }}
        >
          <XAxis
            dataKey="label"
            tickLine={false}
            tickMargin={10}
            axisLine={false}
            interval={tickInterval}
            tickFormatter={tickFormatter}
          />

          <YAxis hide domain={[0, yMax ?? "auto"]} />

          <Tooltip cursor={false} content={() => null} />

          <Bar
            dataKey="value"
            fill="var(--color-value-0)"
            radius={4}
            shape={(props: BarShapeProps) => <HoverTraceBarShape {...props} highlightedIndex={selectedIndex} />}
            activeBar={(props: BarShapeProps) => <HoverTraceBarShape {...props} highlightedIndex={selectedIndex} />}
          />

          <ReferenceLine
            y={springValue}
            stroke="var(--foreground)"
            strokeDasharray="3 3"
            label={<HoverTraceLabel text={fmt.format(selected.value)} />}
          />
        </BarChart>
      </ChartContainer>
    </div>
  );
}

interface HoverTraceLabelProps {
  viewBox?: CartesianViewBox;
  text: string;
}

const HoverTraceLabel = ({ viewBox, text }: HoverTraceLabelProps) => {
  const x = viewBox?.x ?? 0;
  const y = viewBox?.y ?? 0;
  const width = text.length * 7.4 + 12;

  return (
    <>
      <rect x={x - CHART_MARGIN} y={y - 9} width={width} height={18} fill="var(--foreground)" rx={4} />
      <text
        className="font-mono text-[11px]"
        fontWeight={600}
        x={x - CHART_MARGIN + 6}
        y={y + 4}
        fill="var(--background)"
      >
        {text}
      </text>
      <ellipse cx={"99.5%"} cy={y} rx={3} ry={3} fill="var(--foreground)" />
    </>
  );
};

type HoverTraceBarShapeProps = BarShapeProps & {
  highlightedIndex: number;
};

const HoverTraceBarShape = (props: HoverTraceBarShapeProps) => {
  const { x, y, width, height, fill, index, isActive, highlightedIndex } = props;

  const fillOpacity = isActive || index === highlightedIndex ? 1 : 0.2;

  return (
    <g>
      <Rectangle {...props} fill="transparent" pointerEvents="all" />
      <Rectangle
        x={x}
        y={y}
        width={width}
        height={height}
        radius={4}
        fill={fill}
        fillOpacity={fillOpacity}
        stroke={isActive ? "var(--foreground)" : undefined}
        strokeOpacity={isActive ? 0.35 : undefined}
        strokeWidth={isActive ? 1 : undefined}
        className="transition-opacity duration-200"
      />
    </g>
  );
};

export default EvilHoverTraceBarChart;
