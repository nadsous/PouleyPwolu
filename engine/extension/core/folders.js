// Les groupes conservent leurs identifiants quand on les range dans un autre groupe.
export function parentChoices(groups, id) {
  const hidden = new Set([id]);
  for (let size = 0; size !== hidden.size;) {
    size = hidden.size;
    for (const g of groups) if (hidden.has(g.parentId)) hidden.add(g.id);
  }
  return groups.filter(g => !hidden.has(g.id));
}

export function pruneGroups(groups, tabs) {
  const index = new Map(groups.map(g => [g.id, g]));
  const keep = new Set();
  for (const t of tabs) {
    let g = index.get(t.groupId);
    const path = new Set();
    while (g) {
      keep.add(g.id);
      path.add(g.id);
      if (path.has(g.parentId) || !index.has(g.parentId)) delete g.parentId;
      g = index.get(g.parentId);
    }
  }
  return groups.filter(g => keep.has(g.id));
}
