// "guid":"histogramA5E8166AB52B4257A5C8EB99F84B877A",
"use strict";

import "core-js/stable";
import * as d3 from "d3";
import powerbi from "powerbi-visuals-api";

import IVisual = powerbi.extensibility.IVisual;
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import EnumerateVisualObjectInstancesOptions = powerbi.EnumerateVisualObjectInstancesOptions;
import VisualObjectInstance = powerbi.VisualObjectInstance;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import {
  createTooltipServiceWrapper,
  TooltipEventArgs,
  ITooltipServiceWrapper,
} from "powerbi-visuals-utils-tooltiputils";

function parseNum(p: any): number | null {
  if (p === null || p === undefined) return null;
  if (typeof p === "string" && p.trim() === "") return null; // ← ورودی خالی
  const n = Number(p);
  return isNaN(n) ? null : n;
}

type Point = { x: number; w: number };

// تبدیل امن رشته/عدد به number (رشته‌های کامادار هم پشتیبانی می‌شود)
function toNumberOrNull(v: any): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return isNaN(v) ? null : v;
  if (typeof v === "string") {
    var s = v.replace(/,/g, "").trim();
    if (s === "") return null;
    var n = parseFloat(s);
    return isNaN(n) ? null : n;
  }
  return null;
}

export class Visual implements IVisual {
  private target: HTMLElement;
  private host: IVisualHost;
  // private allCategories: any[] = [];
  // private allMeasures: any[] = [];
  private allX: any[] = [];
  private allKey: any[] = [];
  private allW: any[] = [];

  private svg: d3.Selection<SVGSVGElement, unknown, null, undefined>;
  private binCount: number = 5;
  private binWidth: number | null = null;
  private underflowBin: number | null = null;
  private overflowBin: number | null = null;
  private fillColor: string = "#FF9900";
  private fontFamily: string = "Tahoma";
  private fontSize: number = 12;
  private fontColor: string = "#000000";
  // private chartTitle: string = "تعداد (Count)";
  private xAxisTitle: string = "مقدار (Value)";
  private xAxisFontFamily: string = "Tahoma";
  private xAxisFontSize: number = 12;
  private xAxisFontColor: string = "#000000";
  private xAxisDisplayUnits:
    | "none"
    | "thousands"
    | "millions"
    | "billions"
    | "auto" = "none";
  private xAxisDecimalPlaces: number = 0;

  private yAxisTitle: string = "تعداد (Count)";
  private yAxisFontFamily: string = "Tahoma";
  private yAxisFontSize: number = 12;
  private yAxisFontColor: string = "#000000";
  private yAxisDisplayUnits:
    | "none"
    | "thousands"
    | "millions"
    | "billions"
    | "auto" = "none";
  private yAxisDecimalPlaces: number = 0;

  private dataLabelShow: boolean = true;
  private dataLabelFontFamily: string = "Tahoma";
  private dataLabelFontSize: number = 12;
  private dataLabelFontColor: string = "#000000";

  private applySettings: boolean = false;
  private tooltipServiceWrapper: ITooltipServiceWrapper;

  private formatWithUnits(
    value: number,
    units: "none" | "thousands" | "millions" | "billions" | "auto",
    decimals: number,
    autoBasedOn?: number
  ): string {
    var divisor = 1;
    var suffix = "";

    // اگر autoBasedOn تعریف نشده بود از value استفاده کن
    var v =
      typeof autoBasedOn !== "undefined" && autoBasedOn !== null
        ? Math.abs(autoBasedOn)
        : Math.abs(value);

    function pick(u: string) {
      if (u === "billions") return { d: 1e9, s: "B" };
      if (u === "millions") return { d: 1e6, s: "M" };
      if (u === "thousands") return { d: 1e3, s: "K" };
      return { d: 1, s: "" };
    }

    if (units === "auto") {
      var u = "none";
      if (v >= 1e9) u = "billions";
      else if (v >= 1e6) u = "millions";
      else if (v >= 1e3) u = "thousands";
      var picked = pick(u);
      divisor = picked.d;
      suffix = picked.s;
    } else {
      var picked = pick(units);
      divisor = picked.d;
      suffix = picked.s;
    }

    var num = value / divisor;
    var opts: Intl.NumberFormatOptions = {
      minimumFractionDigits: Math.max(0, decimals),
      maximumFractionDigits: Math.max(0, decimals),
    };

    return num.toLocaleString(undefined, opts) + suffix;
  }

  constructor(options: VisualConstructorOptions) {
    this.target = options.element;
    this.host = options.host;
    this.svg = d3.select(this.target).append("svg").classed("histogram", true);
    this.tooltipServiceWrapper = createTooltipServiceWrapper(
      this.host.tooltipService,
      this.target
    );
  }

  public update(options: VisualUpdateOptions): void {
    // --- اندازه و بوم ---
    const width = options.viewport.width;
    const height = options.viewport.height;
    const margin = { top: 50, right: 30, bottom: 140, left: 60 };
    const innerWidth = width - margin.left - margin.right;
    const innerHeight = height - margin.top - margin.bottom;

    this.svg.attr("width", width).attr("height", height);
    this.svg.selectAll("*").remove();

    const container = this.svg
      .append("g")
      .attr("transform", "translate(" + margin.left + "," + margin.top + ")");

    // --- dataView ---
    const dataView =
      options.dataViews && options.dataViews.length > 0
        ? options.dataViews[0]
        : null;
    if (!dataView) return;

    // کمک‌تابع: تبدیل امن به عدد
    function toNumberOrNull(v: any): number | null {
      if (v === null || v === undefined) return null;
      if (typeof v === "number") return isNaN(v) ? null : v;
      if (typeof v === "string") {
        const s = v.replace(/,/g, "").trim();
        if (s === "") return null;
        const n = parseFloat(s);
        return isNaN(n) ? null : n;
      }
      return null;
    }

    // --- ستون‌ها ---
    const catCols =
      dataView.categorical && dataView.categorical.categories
        ? dataView.categorical.categories
        : [];
    const valCols =
      dataView.categorical && dataView.categorical.values
        ? dataView.categorical.values
        : [];

    let xCol: any = null;
    let keyCol: any = null;
    for (let iCol = 0; iCol < catCols.length; iCol++) {
      const c = catCols[iCol];
      if (c && c.source && c.source.roles) {
        if (!xCol && c.source.roles["category"]) xCol = c;
        if (!keyCol && c.source.roles["groupKey"]) keyCol = c;
      }
    }

    const valCol: any = valCols && valCols.length > 0 ? valCols[0] : null;

    const xPart = xCol ? xCol.values : [];
    const keyPart = keyCol ? keyCol.values : [];
    const wPart = valCol ? valCol.values : [];

    // --- پشتیبانی paging (window:1000) ---
    const hasMore =
      dataView && dataView.metadata && (dataView as any).metadata.segment;

    if (!hasMore) {
      (this as any).allX = [];
      (this as any).allKey = [];
      (this as any).allW = [];
    }
    (this as any).allX.push.apply((this as any).allX, xPart);
    (this as any).allKey.push.apply((this as any).allKey, keyPart);
    (this as any).allW.push.apply((this as any).allW, wPart);

    if (hasMore) {
      this.host.fetchMoreData();
      return;
    }

    // --- ردیف‌ها ---
    type Row = { x: number; key: string; w: number };
    const rows: Row[] = [];
    const allX: any[] = (this as any).allX || [];
    const allKey: any[] = (this as any).allKey || [];
    const allW: any[] = (this as any).allW || [];

    const N = Math.max(allX.length, allKey.length, allW.length);
    for (let i = 0; i < N; i++) {
      const xN = toNumberOrNull(allX[i]);
      if (xN === null) continue;
      const key = keyCol ? String(allKey[i]) : "r" + i;
      let w = valCol ? Number(allW[i]) : 1;
      if (isNaN(w)) w = 1;
      rows.push({ x: xN, key: key, w: w });
    }
    if (rows.length === 0) return;

    const useDistinctByKey = !!keyCol;

    let rowsForBin: Row[];
    if (useDistinctByKey) {
      // هر CustomerRef فقط یکبار (وزن = 1)
      const seen = new Set<string>();
      rowsForBin = [];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (!seen.has(r.key)) {
          seen.add(r.key);
          rowsForBin.push({ x: r.x, key: r.key, w: 1 });
        }
      }
    } else {
      rowsForBin = rows;
    }

    const numericValues = rowsForBin.map((r) => r.x);
    // const useDistinctByKey = !!keyCol;

    // --- تنظیمات general ---
    if (
      dataView.metadata &&
      dataView.metadata.objects &&
      (dataView.metadata.objects as any)["general"]
    ) {
      const generalProps: any = (dataView.metadata.objects as any)["general"];
      (this as any).applySettings = !!generalProps["applySettings"];

      if ((this as any).applySettings) {
        const binCountVal = parseNum(generalProps["binCount"]);
        const binWidthVal = parseNum(generalProps["binWidth"]);
        const underVal = parseNum(generalProps["underflowBin"]);
        const overVal = parseNum(generalProps["overflowBin"]);

        (this as any).binCount = binCountVal !== null ? binCountVal : 5;
        (this as any).binWidth =
          binWidthVal !== null && binWidthVal > 0 ? binWidthVal : null;
        (this as any).underflowBin = underVal !== null ? underVal : null;
        (this as any).overflowBin = overVal !== null ? overVal : null;

        if (
          generalProps["fillColor"] &&
          generalProps["fillColor"].solid &&
          generalProps["fillColor"].solid.color
        ) {
          (this as any).fillColor = generalProps["fillColor"].solid.color;
        } else {
          (this as any).fillColor = "#FF9900";
        }
      }
    }

    // --- تنظیمات font ---
    if (
      dataView.metadata &&
      dataView.metadata.objects &&
      (dataView.metadata.objects as any)["fontSettings"]
    ) {
      const fontProps: any = (dataView.metadata.objects as any)["fontSettings"];
      (this as any).fontFamily = fontProps["fontFamily"]
        ? String(fontProps["fontFamily"])
        : "Tahoma";
      (this as any).fontSize = fontProps["fontSize"]
        ? Number(fontProps["fontSize"])
        : 12;
      if (
        fontProps["fontColor"] &&
        fontProps["fontColor"].solid &&
        fontProps["fontColor"].solid.color
      ) {
        (this as any).fontColor = fontProps["fontColor"].solid.color;
      } else {
        (this as any).fontColor = "#000000";
      }
    }

    const objs =
      dataView.metadata && dataView.metadata.objects
        ? dataView.metadata.objects
        : null;

    // --- تنظیمات X ---
    if (objs && (objs as any)["axisSettingsX"]) {
      const xProps: any = (objs as any)["axisSettingsX"];
      if (xProps["xAxisTitle"] != null)
        (this as any).xAxisTitle = String(xProps["xAxisTitle"]);
      if (xProps["xAxisFontFamily"] != null)
        (this as any).xAxisFontFamily = String(xProps["xAxisFontFamily"]);
      if (xProps["xAxisFontSize"] != null) {
        const fs = Number(xProps["xAxisFontSize"]);
        if (!isNaN(fs)) (this as any).xAxisFontSize = fs;
      }
      if (
        xProps["xAxisFontColor"] &&
        xProps["xAxisFontColor"].solid &&
        xProps["xAxisFontColor"].solid.color
      ) {
        (this as any).xAxisFontColor = xProps["xAxisFontColor"].solid.color;
      }
      if (xProps["xAxisDisplayUnits"] != null) {
        (this as any).xAxisDisplayUnits = String(xProps["xAxisDisplayUnits"]);
      }
      if (xProps["xAxisDecimalPlaces"] != null) {
        const dp = Number(xProps["xAxisDecimalPlaces"]);
        if (!isNaN(dp)) (this as any).xAxisDecimalPlaces = dp;
      }
    }

    // --- تنظیمات Y ---
    if (objs && (objs as any)["axisSettingsY"]) {
      const yProps: any = (objs as any)["axisSettingsY"];
      if (yProps["yAxisTitle"] != null)
        (this as any).yAxisTitle = String(yProps["yAxisTitle"]);
      if (yProps["yAxisFontFamily"] != null)
        (this as any).yAxisFontFamily = String(yProps["yAxisFontFamily"]);
      if (yProps["yAxisFontSize"] != null) {
        const yfs = Number(yProps["yAxisFontSize"]);
        if (!isNaN(yfs)) (this as any).yAxisFontSize = yfs;
      }
      if (
        yProps["yAxisFontColor"] &&
        yProps["yAxisFontColor"].solid &&
        yProps["yAxisFontColor"].solid.color
      ) {
        (this as any).yAxisFontColor = yProps["yAxisFontColor"].solid.color;
      }
      if (yProps["yAxisDisplayUnits"] != null) {
        (this as any).yAxisDisplayUnits = String(yProps["yAxisDisplayUnits"]);
      }
      if (yProps["yAxisDecimalPlaces"] != null) {
        const ydp = Number(yProps["yAxisDecimalPlaces"]);
        if (!isNaN(ydp)) (this as any).yAxisDecimalPlaces = ydp;
      }
    }

    // --- min / max ---
    let minVal = d3.min(numericValues) as number;
    let maxVal = d3.max(numericValues) as number;
    if (typeof minVal !== "number" || isNaN(minVal)) minVal = 0;
    if (typeof maxVal !== "number" || isNaN(maxVal)) maxVal = 0;
    const min = minVal;
    const max = maxVal;

    // --- ساخت بین‌ها ---
    type Bin = {
      x0: number | null;
      x1: number | null;
      keys: Set<string>;
      total: number;
    };
    const binsFinal: Bin[] = [];

    // Underflow / Overflow checks
    const useUnderflow =
      (this as any).underflowBin !== null &&
      rowsForBin.some(
        function (r) {
          return r.x < ((this as any).underflowBin as number);
        }.bind(this)
      );

    const useOverflow =
      (this as any).overflowBin !== null &&
      rowsForBin.some(
        function (r) {
          return r.x > ((this as any).overflowBin as number);
        }.bind(this)
      );

    const EPS = 1e-10;

    // Accumulators
    const members: Array<Set<string>> = [];
    const sums: number[] = [];
    const ensureAccumulators = () => {
      members.length = 0;
      sums.length = 0;
      for (let i = 0; i < binsFinal.length; i++) {
        members.push(new Set<string>());
        sums.push(0);
      }
    };
    const addToBin = (binIndex: number, rowIndex: number, weight: number) => {
      if (binIndex < 0 || binIndex >= binsFinal.length) return;
      if (useDistinctByKey) {
        members[binIndex].add(rowsForBin[rowIndex].key);
      } else {
        sums[binIndex] += weight;
      }
    };
    const finalizeTotals = () => {
      for (let bi = 0; bi < binsFinal.length; bi++) {
        binsFinal[bi].total = useDistinctByKey ? members[bi].size : sums[bi];
      }
    };

    // --- binWidth case ---
    if ((this as any).binWidth !== null) {
      const actualMin =
        (this as any).underflowBin !== null
          ? ((this as any).underflowBin as number)
          : min;
      const actualMax =
        (this as any).overflowBin !== null
          ? ((this as any).overflowBin as number)
          : max;

      // underflow bin
      if ((this as any).underflowBin !== null) {
        binsFinal.push({
          x0: null,
          x1: (this as any).underflowBin as number,
          keys: new Set<string>(),
          total: 0,
        });
      }

      // main bins
      let iBin = 0;
      while (
        actualMin + iBin * ((this as any).binWidth as number) <
        actualMax - EPS
      ) {
        const x0 = actualMin + iBin * ((this as any).binWidth as number);
        const x1 = x0 + ((this as any).binWidth as number);
        binsFinal.push({
          x0: x0,
          x1: x1,
          keys: new Set<string>(),
          total: 0,
        });
        iBin++;
      }

      // overflow bin
      if ((this as any).overflowBin !== null) {
        binsFinal.push({
          x0: (this as any).overflowBin as number,
          x1: null,
          keys: new Set<string>(),
          total: 0,
        });
      }

      ensureAccumulators();

      for (let i = 0; i < rowsForBin.length; i++) {
        const v = rowsForBin[i].x;
        const m = rowsForBin[i].w;

        if (
          (this as any).underflowBin !== null &&
          v <= ((this as any).underflowBin as number) + EPS
        ) {
          addToBin(0, i, m);
          continue;
        }
        if (
          (this as any).overflowBin !== null &&
          v > ((this as any).overflowBin as number) + EPS
        ) {
          addToBin(binsFinal.length - 1, i, m);
          continue;
        }

        const startIndex = (this as any).underflowBin !== null ? 1 : 0;
        const endIndex =
          (this as any).overflowBin !== null
            ? binsFinal.length - 2
            : binsFinal.length - 1;

        for (let j = startIndex; j <= endIndex; j++) {
          const bin = binsFinal[j];
          const isFirst = j === startIndex;
          const isLast = j === endIndex;
          if (
            (isFirst &&
              v >= (bin.x0 as number) - EPS &&
              v <= (bin.x1 as number) + EPS) ||
            (!isFirst &&
              v > (bin.x0 as number) + EPS &&
              (v <= (bin.x1 as number) + EPS || isLast))
          ) {
            addToBin(j, i, m);
            break;
          }
        }
      }

      finalizeTotals();
    } else {
      const bwAuto = (max - min) / (this as any).binCount;
      for (let bi = 0; bi < (this as any).binCount; bi++) {
        const ax0 = min + bi * bwAuto;
        const ax1 = ax0 + bwAuto;
        binsFinal.push({ x0: ax0, x1: ax1, keys: new Set<string>(), total: 0 });
      }

      ensureAccumulators();

      for (let t = 0; t < rowsForBin.length; t++) {
        const vv2 = rowsForBin[t].x;
        const mm2 = rowsForBin[t].w;
        for (let bi = 0; bi < binsFinal.length; bi++) {
          const b = binsFinal[bi];
          const last = bi === binsFinal.length - 1;
          if (
            (last && vv2 >= (b.x0 as number) && vv2 <= (b.x1 as number)) ||
            (vv2 >= (b.x0 as number) && vv2 < (b.x1 as number))
          ) {
            addToBin(bi, t, mm2);
            break;
          }
        }
      }

      finalizeTotals();
    }

    // --- لیبل‌های محور X ---
    const xAutoMax = Math.max(Math.abs(min), Math.abs(max));
    const fmtX = (n: number) =>
      this.formatWithUnits(
        n,
        (this as any).xAxisDisplayUnits,
        (this as any).xAxisDecimalPlaces,
        xAutoMax
      );

    const xLabels: string[] = [];
    for (let xb = 0; xb < binsFinal.length; xb++) {
      const binObj = binsFinal[xb];
      const firstMid =
        binsFinal.length > 1 && binsFinal[1].x0 != null
          ? (binsFinal[1].x0 as number)
          : min;
      const lastMid =
        binsFinal.length > 1 && binsFinal[binsFinal.length - 2].x1 != null
          ? (binsFinal[binsFinal.length - 2].x1 as number)
          : max;

      const fromVal = binObj.x0 === null ? firstMid : (binObj.x0 as number);
      const toVal = binObj.x1 === null ? lastMid : (binObj.x1 as number);

      if (binObj.x0 === null) xLabels.push("<= " + fmtX(toVal));
      else if (binObj.x1 === null) xLabels.push(fmtX(toVal) + "+");
      else xLabels.push("[" + fmtX(fromVal) + " - " + fmtX(toVal) + "]");
    }

    // --- مقیاس‌ها ---
    const xScale = d3
      .scaleBand()
      .domain(xLabels)
      .range([0, innerWidth])
      .padding(0.05);
    const yMax =
      d3.max(binsFinal, function (d) {
        return d.total;
      }) || 0;
    const y = d3.scaleLinear().domain([0, yMax]).range([innerHeight, 0]);

    // --- Bars ---
    const barGroups = container
      .selectAll(".bar")
      .data(binsFinal)
      .enter()
      .append("g")
      .classed("bar", true)
      .attr("transform", function (_d, i) {
        return (
          "translate(" + xScale(xLabels[i]) + "," + y(binsFinal[i].total) + ")"
        );
      });

    barGroups
      .append("rect")
      .attr("width", xScale.bandwidth())
      .attr("height", function (d) {
        return Math.max(0, innerHeight - y(d.total));
      })
      .attr("fill", (this as any).fillColor);

    barGroups.each((d, i, nodes) => {
      const bar = d3.select(nodes[i]);

      this.tooltipServiceWrapper.addTooltip(
        bar,
        () => [
          {
            displayName: "Range",
            value: xLabels[i],
          },
          {
            displayName: "Count",
            value: d.total.toString(),
          },
        ],
        () => null
      );
    });

    if ((this as any).dataLabelShow) {
      barGroups
        .append("text")
        .attr("dy", "-0.5em")
        .attr("x", xScale.bandwidth() / 2)
        .attr("text-anchor", "middle")
        .style("font-family", (this as any).dataLabelFontFamily)
        .style("font-size", (this as any).dataLabelFontSize + "px")
        .style("fill", (this as any).dataLabelFontColor)
        .text(function (d) {
          return d.total.toString();
        });
    }

    // --- محور X ---
    const avgCharPx = Math.max(6, (this as any).xAxisFontSize * 0.6);
    const estLabelWidths = xLabels.map(function (lbl) {
      return lbl.length * avgCharPx;
    });
    const maxLabelW = d3.max(estLabelWidths) || 0;
    const band = xScale.bandwidth();
    const shouldRotate = maxLabelW > band * 0.9;

    let tickValues: string[] = [];
    if (shouldRotate) {
      const targetPxPerTick = 60;
      const maxTicks = Math.max(1, Math.floor(innerWidth / targetPxPerTick));
      const step = Math.ceil(xLabels.length / maxTicks);
      for (let ii = 0; ii < xLabels.length; ii++) {
        if (ii % step === 0) tickValues.push(xLabels[ii]);
      }
    } else {
      tickValues = xLabels.slice();
    }

    const xAxis = d3.axisBottom(xScale).tickValues(tickValues);
    const xAxisG = container
      .append("g")
      .attr("class", "x-axis")
      .attr("transform", "translate(0," + innerHeight + ")")
      .call(xAxis as any);

    const xTicks = xAxisG
      .selectAll("text")
      .style("font-family", (this as any).xAxisFontFamily)
      .style("font-size", (this as any).xAxisFontSize + "px")
      .style("fill", (this as any).xAxisFontColor);

    if (shouldRotate) {
      xTicks
        .attr("transform", "rotate(-65)")
        .style("text-anchor", "end")
        .attr("dx", "-0.6em")
        .attr("dy", "0.15em");
    } else {
      xTicks
        .attr("transform", null)
        .style("text-anchor", "middle")
        .attr("dx", "0")
        .attr("dy", "0.71em");
    }

    container.selectAll(".x-axis-title").remove();
    const titleY =
      innerHeight +
      (shouldRotate ? Math.max(110, (this as any).xAxisFontSize * 5) : 35);
    container
      .append("text")
      .attr("class", "x-axis-title")
      .attr("x", innerWidth / 2)
      .attr("y", titleY)
      .attr("text-anchor", "middle")
      .style("font-family", (this as any).xAxisFontFamily)
      .style("font-size", (this as any).xAxisFontSize + "px")
      .style("fill", (this as any).xAxisFontColor)
      .text((this as any).xAxisTitle);

    // --- محور Y ---
    const fmtY = (n: number) =>
      this.formatWithUnits(
        n,
        (this as any).yAxisDisplayUnits,
        (this as any).yAxisDecimalPlaces,
        yMax
      );

    const yAxisG = container.append("g").call(
      d3.axisLeft(y).tickFormat(function (d: any) {
        return fmtY(+d) as any;
      }) as any
    );

    yAxisG
      .selectAll("text")
      .style("font-family", (this as any).yAxisFontFamily)
      .style("font-size", (this as any).yAxisFontSize + "px")
      .style("fill", (this as any).yAxisFontColor);

    container
      .append("text")
      .attr("transform", "rotate(-90)")
      .attr("x", -innerHeight / 2)
      .attr("y", -50)
      .attr("text-anchor", "middle")
      .style("font-family", (this as any).yAxisFontFamily)
      .style("font-size", (this as any).yAxisFontSize + "px")
      .style("fill", (this as any).yAxisFontColor)
      .text((this as any).yAxisTitle);
  }

  public enumerateObjectInstances(
    options: EnumerateVisualObjectInstancesOptions
  ): VisualObjectInstance[] {
    const instances: VisualObjectInstance[] = [];
    // return [
    //   {
    //     objectName: "general",
    //     properties: {
    //       binCount: this.binCount,
    //       binWidth: this.binWidth,
    //       underflowBin: this.underflowBin,
    //       overflowBin: this.overflowBin,
    //       fillColor: { solid: { color: this.fillColor || "#FF9900" } },
    //     },
    //     selector: null,
    //   },
    // ];
    if (options.objectName === "general") {
      instances.push({
        objectName: "general",
        properties: {
          applySettings: this.applySettings, // وضعیت فعلی سوییچ را برگردان
          binCount: this.binCount, // همیشه عدد دارد
          binWidth: this.binWidth !== null ? this.binWidth : null,
          underflowBin: this.underflowBin !== null ? this.underflowBin : null,
          overflowBin: this.overflowBin !== null ? this.overflowBin : null,
          fillColor: { solid: { color: this.fillColor || "#FF9900" } },
        },
        selector: null,
      });
    }

    if (options.objectName === "fontSettings") {
      instances.push({
        objectName: "fontSettings",
        properties: {
          fontFamily: this.fontFamily || "Tahoma",
          fontSize: this.fontSize || 12,
          fontColor: { solid: { color: this.fontColor || "#000000" } },
        },
        selector: null,
      });
    }

    // if (options.objectName === "chartSettings") {
    //   instances.push({
    //     objectName: "chartSettings",
    //     properties: {
    //       chartTitle: this.chartTitle,
    //     },
    //     selector: null,
    //   });
    // }
    if (options.objectName === "axisSettingsX") {
      instances.push({
        objectName: "axisSettingsX",
        properties: {
          xAxisTitle: this.xAxisTitle,
          xAxisFontFamily: this.xAxisFontFamily,
          xAxisFontSize: this.xAxisFontSize,
          xAxisFontColor: { solid: { color: this.xAxisFontColor } },

          // ➜ جدیدها
          xAxisDisplayUnits: this.xAxisDisplayUnits,
          xAxisDecimalPlaces: this.xAxisDecimalPlaces,
        },
        selector: null,
      });
    }

    if (options.objectName === "axisSettingsY") {
      instances.push({
        objectName: "axisSettingsY",
        properties: {
          yAxisTitle: this.yAxisTitle,
          yAxisFontFamily: this.yAxisFontFamily,
          yAxisFontSize: this.yAxisFontSize,
          yAxisFontColor: { solid: { color: this.yAxisFontColor } },

          // ➜ جدیدها
          yAxisDisplayUnits: this.yAxisDisplayUnits,
          yAxisDecimalPlaces: this.yAxisDecimalPlaces,
        },
        selector: null,
      });
    }

    if (options.objectName === "dataLabelSettings") {
      instances.push({
        objectName: "dataLabelSettings",
        properties: {
          dataLabelShow: this.dataLabelShow,
          dataLabelFontFamily: this.dataLabelFontFamily,
          dataLabelFontSize: this.dataLabelFontSize,
          dataLabelFontColor: { solid: { color: this.dataLabelFontColor } },
        },
        selector: null,
      });
    }
    return instances;
  }
}
