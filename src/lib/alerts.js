// Every alert has the same priority: active ones first (newest first),
// then recovered ones (most recently recovered first).
export function sortAlerts(list) {
  return list.slice().sort((a, b) => {
    if (a.status !== b.status) return a.status === "active" ? -1 : 1;
    if (a.status === "active") return b.since - a.since;
    return (b.recoveredAt ?? 0) - (a.recoveredAt ?? 0);
  });
}
