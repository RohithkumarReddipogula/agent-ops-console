const columns = [
  { label: "Agent" },
  { label: "Started (UTC)" },
  { label: "Duration", numeric: true },
  { label: "Cost", numeric: true },
  { label: "Steps", numeric: true },
  { label: "Status" },
  { label: "Outcome" },
];

export function RunsTable({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm tabular-nums">
        <thead className="border-b border-foreground/20 text-foreground/60">
          <tr>
            {columns.map((c) => (
              <th
                key={c.label}
                scope="col"
                className={`py-2 pr-4 font-medium last:pr-0 ${c.numeric ? "text-right" : ""}`}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-foreground/10">{children}</tbody>
      </table>
    </div>
  );
}

export function TableMessage({ children }: { children: React.ReactNode }) {
  return (
    <tr>
      <td
        colSpan={columns.length}
        className="py-12 text-center text-foreground/60"
      >
        {children}
      </td>
    </tr>
  );
}
