import { useEffect, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Clock3, Cpu, HardDrive, MemoryStick, MonitorDot, Pause, Play, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, desktop, type Metrics } from "./api";
import { Stat, useFormat } from "./Library";

const historyLimit = 180_000;
const samplingInterval = 2_000;
const clampPercent = (value: number) => Math.min(100, Math.max(0, value));
const ramShare = (metrics: Metrics) =>
  metrics.ram_total > 0 ? clampPercent(100 * metrics.ram_used / metrics.ram_total) : null;

type Sample = { at: number; cpu: number; ram: number | null };
type Channel = "cpu" | "ram";

function UsageBar({ value, label }: { value: number; label: string }) {
  return <progress className="monitor-meter" max={100} value={clampPercent(value)} aria-label={label} />;
}

function History({
  samples, channel, label, percent, windowMs,
}: {
  samples: Sample[];
  channel: Channel;
  label: string;
  percent: (value: number) => string;
  windowMs: number;
}) {
  const { t } = useTranslation();
  const gradient = useId();
  const end = samples.at(-1)?.at ?? 0;
  const segments: Array<Array<{ x: number; y: number }>> = [];
  let previousAt: number | null = null;
  for (const sample of samples) {
    const value = sample[channel];
    if (end - sample.at > windowMs || value == null) continue;
    if (previousAt == null || sample.at - previousAt > samplingInterval * 3) segments.push([]);
    segments.at(-1)?.push({ x: 600 * (1 - (end - sample.at) / windowMs), y: 150 * (1 - value / 100) });
    previousAt = sample.at;
  }
  const last = segments.at(-1)?.at(-1);
  const values = samples
    .filter((sample) => end - sample.at <= windowMs)
    .map((sample) => sample[channel])
    .filter((value): value is number => value != null);
  const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  return (
    <>
      <div className="monitor-chart" data-channel={channel}>
        <div className="monitor-axis" aria-hidden="true">
          {[100, 75, 50, 25, 0].map((mark) => <span key={mark}>{percent(mark)}</span>)}
        </div>
        <svg role="img" aria-label={label} viewBox="0 -2 603 154" preserveAspectRatio="none">
          <defs><linearGradient id={gradient} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="currentColor" stopOpacity=".32" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient></defs>
          {[0, 37.5, 75, 112.5, 150].map((y) => (
            <line key={y} x1="0" x2="600" y1={y} y2={y} stroke="var(--bd)" />
          ))}
          {segments.map((points) => {
            const first = points[0];
            const end = points.at(-1);
            if (!end || points.length < 2) return null;
            const line = points.map(({ x, y }) => `${x},${y}`).join(" ");
            return <g key={first.x}>
              <polygon points={`${first.x},150 ${line} ${end.x},150`} fill={`url(#${gradient})`} />
              <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
            </g>;
          })}
          {last && <circle cx={last.x} cy={last.y} r="2" fill="currentColor" />}
        </svg>
        {!segments.some((segment) => segment.length > 1) && <span className="monitor-chart-empty">{t(desktop ? "monitorWaiting" : "na")}</span>}
      </div>
      <div className="monitor-chart-time mut"><span>{t("monitorPeriod", { seconds: windowMs / 1000 })}</span><span>{t("monitorNow")}</span></div>
      {average != null && <dl className="monitor-window-stats">
        <div><dt>{t("average")}</dt><dd>{percent(average)}</dd></div>
        <div><dt>{t("monitorPeak")}</dt><dd>{percent(Math.max(...values))}</dd></div>
      </dl>}
    </>
  );
}

export default function Monitor() {
  const { t, i18n } = useTranslation();
  const { bytes, duration } = useFormat();
  const [channel, setChannel] = useState<Channel>("cpu");
  const [samples, setSamples] = useState<Sample[]>([]);
  const [paused, setPaused] = useState(false);
  const [windowMs, setWindowMs] = useState(60_000);
  const query = useQuery({
    queryKey: ["metrics"], queryFn: api.metrics, enabled: desktop && !paused,
    staleTime: 0, refetchInterval: samplingInterval, refetchIntervalInBackground: false,
  });
  const metrics = query.data;
  const updatedAt = query.dataUpdatedAt;
  useEffect(() => {
    if (!metrics || !updatedAt) return;
    setSamples((previous) => {
      if (previous.at(-1)?.at === updatedAt) return previous;
      return [
        ...previous.filter((sample) => updatedAt - sample.at <= historyLimit).slice(-179),
        { at: updatedAt, cpu: clampPercent(metrics.cpu), ram: ramShare(metrics) },
      ];
    });
  }, [metrics, updatedAt]);

  const formatPercent = new Intl.NumberFormat(i18n.language, { style: "percent", maximumFractionDigits: 0 });
  const percent = (value: number) => formatPercent.format(clampPercent(value) / 100);
  const ram = metrics ? ramShare(metrics) : null;
  const current = channel === "cpu" ? metrics?.cpu : ram;

  return (
    <div className="monitor-page stack">
      <div className="monitor-toolbar">
        <span className="monitor-status" data-live={Boolean(metrics && !query.isError && !paused)}>
          <Activity size={16} aria-hidden="true" />
          {t(!desktop ? "na" : paused ? "monitorPaused" : query.isError ? (metrics ? "monitorStale" : "na") : metrics ? "monitorLive" : "monitorLoading")}
        </span>
        {desktop && <div className="monitor-controls">
          <button className="btn g" type="button" onClick={() => setPaused(!paused)}>
            {paused ? <Play size={15} /> : <Pause size={15} />}
            {t(paused ? "monitorResume" : "monitorPause")}
          </button>
          <button className="ib monitor-refresh" type="button" onClick={() => void query.refetch()}
            disabled={query.isFetching} aria-label={t("monitorRefresh")} title={t("monitorRefresh")}>
            <RefreshCw size={16} aria-hidden="true" />
          </button>
        </div>}
      </div>
      {!desktop && <p className="notice">{t("monitorDesktop")}</p>}
      {query.isError && <p className="alert" role="status">{t("unknown")}</p>}
      <div className="stats monitor-stats">
        <Stat icon={Cpu} label={t("cpu")} value={metrics ? percent(metrics.cpu) : t("na")} />
        <Stat icon={MemoryStick} label={t("ram")} value={ram == null ? t("na") : percent(ram)} />
        <Stat icon={Clock3} label={t("uptime")} value={metrics ? duration(metrics.uptime) : t("na")} />
      </div>
      <div className="monitor-grid">
        <section className="panel monitor-load">
          <div className="monitor-panel-header">
            <h2>{t("monitorLoad")}</h2>
            <div className="monitor-switch" role="group" aria-label={t("monitorLoad")}>
              {(["cpu", "ram"] as const).map((metric) => (
                <button key={metric} type="button" aria-pressed={channel === metric} onClick={() => setChannel(metric)}>
                  {t(metric)}
                </button>
              ))}
            </div>
          </div>
          <p className="monitor-reading">{current == null ? t("na") : percent(current)}</p>
          <History samples={samples} channel={channel} label={channel === "cpu" ? t("loadHistory") : t("monitorMemory")} percent={percent} windowMs={windowMs} />
          <label className="monitor-period">
            {t("range")}
            <select value={windowMs} onChange={(event) => setWindowMs(Number(event.target.value))}>
              {[30, 60, 180].map((secs) => <option key={secs} value={secs * 1000}>{t("monitorPeriod", { seconds: secs })}</option>)}
            </select>
          </label>
        </section>
        <section className="panel monitor-hardware">
          <h2><MonitorDot size={18} aria-hidden="true" />{t("monitorHardware")}</h2>
          <dl>
            <div><dt>{t("system")}</dt><dd>{metrics?.os || t("na")}</dd></div>
            <div><dt>{t("cpu")}</dt><dd>{metrics?.cpu_name || t("na")}</dd></div>
            <div><dt>{t("gpu")}</dt><dd>{metrics?.gpu_name || t("na")}</dd></div>
          </dl>
          {metrics && <p className="mut">{t("monitorGpuUnavailable")}</p>}
        </section>
        <section className="panel">
          <h2><Cpu size={18} aria-hidden="true" />{t("cores")}</h2>
          {metrics?.cores.length ? <div className="monitor-cores">
            {metrics.cores.map((value, index) => {
              const name = `${t("cpu")} ${index + 1}`;
              return <div className="monitor-core" key={index}>
                <div className="monitor-meter-label"><span>{name}</span><b>{percent(value)}</b></div>
                <UsageBar value={value} label={name} />
              </div>;
            })}
          </div> : <p className="mut">{t("monitorNoCores")}</p>}
        </section>
        <div className="stack monitor-resources">
          <section className="panel">
            <h2><MemoryStick size={18} aria-hidden="true" />{t("ram")}</h2>
            {ram != null && metrics ? <>
              <p>{t("capacity", { used: bytes(metrics.ram_used), total: bytes(metrics.ram_total) })}</p>
              <UsageBar value={ram} label={t("monitorMemory")} />
              <p className="mut">{t("free", { free: bytes(metrics.ram_available) })}</p>
            </> : <p className="mut">{t("na")}</p>}
          </section>
          <section className="panel">
            <h2><HardDrive size={18} aria-hidden="true" />{t("storage")}</h2>
            {metrics?.disks.length ? metrics.disks.map((disk, index) => (
              <div className="monitor-drive" key={`${disk.name}-${index}`}>
                <div className="monitor-meter-label"><b>{disk.name}</b><span>{disk.total > 0 ? percent(100 * disk.used / disk.total) : t("na")}</span></div>
                {disk.total > 0 && <UsageBar value={100 * disk.used / disk.total} label={disk.name} />}
                <p className="mut">{t("capacity", { used: bytes(disk.used), total: bytes(disk.total) })}</p>
              </div>
            )) : <p className="mut">{t(metrics ? "monitorNoDisks" : "na")}</p>}
          </section>
        </div>
      </div>
    </div>
  );
}
