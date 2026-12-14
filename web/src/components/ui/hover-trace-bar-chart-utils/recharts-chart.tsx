"use client";

/**
 * Minimal shadcn-style chart container for Recharts.
 * Each config key gets CSS variables `--color-<key>-<i>` (one per colour in its list), with a separate list for
 * dark mode (applied under a `.dark` ancestor), so chart parts can use `fill="var(--color-desktop-0)"`.
 */
import * as React from "react";
import { ResponsiveContainer } from "recharts";

import { cn } from "@/lib/utils";

export type ChartConfig = Record<
  string,
  {
    label?: React.ReactNode;
    colors?: { light: string[]; dark: string[] };
  }
>;

export function ChartContainer({
  id,
  config,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  config: ChartConfig;
  children: React.ComponentProps<typeof ResponsiveContainer>["children"];
}) {
  const uid = React.useId().replace(/:/g, "");
  const chartId = `chart-${id ?? uid}`;
  const css = (mode: "light" | "dark") =>
    Object.entries(config)
      .flatMap(([key, c]) => (c.colors?.[mode] ?? []).map((color, i) => `--color-${key}-${i}: ${color};`))
      .join(" ");

  return (
    <div
      data-chart={chartId}
      className={cn(
        "flex min-h-0 w-full flex-1 justify-center text-xs",
        "[&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-surface]:outline-hidden [&_.recharts-layer]:outline-hidden",
        className,
      )}
      {...props}
    >
      <style>{`[data-chart=${chartId}] { ${css("light")} } .dark [data-chart=${chartId}] { ${css("dark")} }`}</style>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}
