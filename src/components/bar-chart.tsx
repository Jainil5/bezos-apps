export interface BarChartRow {
  label: string;
  value: number;
  valueLabel: string;
  href?: string;
}

/**
 * A dependency-free horizontal bar chart rendered on the server. The numbers
 * come straight from the stored records; the component only draws them.
 */
export function BarChart({
  title,
  rows,
  emptyLabel = "No data",
}: {
  title: string;
  rows: BarChartRow[];
  emptyLabel?: string;
}) {
  const max = rows.reduce((highest, row) => Math.max(highest, row.value), 0);

  if (rows.length === 0) {
    return <p className="muted">{emptyLabel}</p>;
  }

  return (
    <figure className="bar-chart">
      <figcaption className="bar-chart-title">{title}</figcaption>
      <ul className="bar-chart-list">
        {rows.map((row) => {
          const width = max > 0 ? Math.round((row.value / max) * 100) : 0;
          return (
            <li className="bar-row" key={`${row.label}-${row.valueLabel}`}>
              <span className="bar-label">
                {row.href ? <a href={row.href}>{row.label}</a> : row.label}
              </span>
              <span className="bar-track" aria-hidden="true">
                <span className="bar-fill" style={{ width: `${width}%` }} />
              </span>
              <span className="bar-value">{row.valueLabel}</span>
            </li>
          );
        })}
      </ul>
    </figure>
  );
}
