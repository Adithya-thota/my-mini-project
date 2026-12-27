import { EmptyState } from './Primitives';
import { ChartNoAxesColumnIncreasing } from 'lucide-react';

export function MetricGrid({ items }) {
  return <div className="analytics-metrics">{items.map(item => <article className="analytics-metric" key={item.label}>
    <span>{item.label}</span><strong>{item.value}</strong><small>{item.note}</small>
  </article>)}</div>;
}

export function AnalyticsBarList({ title, description, items, emptyText = 'There is not enough released evaluation data to show this chart.' }) {
  return <section className="panel analytics-panel">
    <div className="panel-heading"><div><h2>{title}</h2><p>{description}</p></div></div>
    {!items.length ? <EmptyState icon={ChartNoAxesColumnIncreasing} title="No performance data">{emptyText}</EmptyState> : <div className="analytics-bars" role="list">
      {items.map(item => {
        const value = Number.isFinite(item.percentage) ? Math.max(0, Math.min(100, item.percentage)) : 0;
        return <div className="analytics-bar-row" key={item.id} role="listitem">
          <div className="analytics-bar-label"><strong title={item.label}>{item.label}</strong><span>{item.detail}</span></div>
          <div className="analytics-bar-track" role="img" aria-label={`${item.label}: ${value.toFixed(1)} percent`}><span style={{ width: `${value}%` }} /></div>
          <b>{value.toFixed(1)}%</b>
        </div>;
      })}
    </div>}
  </section>;
}
