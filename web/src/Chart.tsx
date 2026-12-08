import { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import { LineChart, BarChart } from "echarts/charts";
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  TitleComponent,
} from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
echarts.use([
  LineChart,
  BarChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  TitleComponent,
  SVGRenderer,
]);
export default function Chart({
  series,
  xLabel,
  yLabel,
  height = 280,
  bar = false,
}: {
  series: { name: string; data: number[][]; color?: string }[];
  xLabel: string;
  yLabel: string;
  height?: number;
  bar?: boolean;
}) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!el.current) return;
    const chart = echarts.init(el.current, undefined, { renderer: "svg" });
    chart.setOption({
      animation: false,
      color: ["#4c6246", "#9a7138", "#677e88"],
      textStyle: { fontFamily: "Arial", fontSize: 13 },
      grid: { left: 65, right: 25, top: 48, bottom: 55 },
      tooltip: { trigger: "axis" },
      legend: { top: 5 },
      xAxis: {
        type: "value",
        name: xLabel,
        nameLocation: "middle",
        nameGap: 30,
        splitLine: { show: false },
      },
      yAxis: {
        type: "value",
        name: yLabel,
        nameLocation: "end",
        splitLine: { lineStyle: { color: "#e5e7e2" } },
      },
      series: series.map((s) => ({
        name: s.name,
        type: bar ? "bar" : "line",
        data: s.data,
        symbolSize: 4,
        lineStyle: { width: 2, color: s.color },
        itemStyle: { color: s.color },
      })),
    });
    const resize = new ResizeObserver(() => chart.resize());
    resize.observe(el.current);
    return () => {
      resize.disconnect();
      chart.dispose();
    };
  }, [series, xLabel, yLabel, bar]);
  return (
    <div
      ref={el}
      style={{ height, width: "100%" }}
      role="img"
      aria-label={`${yLabel} against ${xLabel}`}
    />
  );
}
