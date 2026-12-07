// One scale for every stage. Each ribbon gets its own slot at both endpoints.
export function layoutSankey(stages, links) {
  const nodeWidth = 14, columnWidth = 205, gap = 24, header = 46;
  const columns = stages.map(() => new Map());
  const node = (stage, name) => {
    const column = columns[stage];
    if (!column.has(name)) column.set(name, { stage, name, incoming: 0, outgoing: 0 });
    return column.get(name);
  };
  const ribbons = links.map((link) => {
    const source = node(link.stage, link.source);
    const target = node(link.stage + 1, link.target);
    source.outgoing += link.value;
    target.incoming += link.value;
    return { ...link, sourceNode: source, targetNode: target };
  });
  const widest = Math.max(...columns.map((column) => column.size));
  const height = Math.max(290, header + widest * 36);
  const width = stages.length * columnWidth;
  const plot = height - header - 18;
  const ordered = columns.map((column) => [...column.values()].sort((a, b) =>
    Math.max(b.incoming, b.outgoing) - Math.max(a.incoming, a.outgoing) || a.name.localeCompare(b.name)));
  const reference = ribbons.reduce((max, link) => Math.max(max, link.value), 0);
  const scale = Math.min(...ordered.map((nodes) => {
    const total = nodes.reduce((sum, item) => sum + Math.max(item.incoming, item.outgoing) / reference, 0);
    return (plot - gap * (nodes.length - 1)) / total;
  }));
  const size = (value) => value / reference * scale;
  ordered.forEach((nodes, stage) => {
    let y = header;
    nodes.forEach((item, index) => {
      item.index = index;
      item.x = 16 + stage * columnWidth;
      item.y = y;
      item.value = Math.max(item.incoming, item.outgoing);
      item.height = size(item.value);
      item.inOffset = item.outOffset = y;
      y += item.height + gap;
    });
  });
  ribbons.sort((a, b) => a.stage - b.stage || a.sourceNode.index - b.sourceNode.index || a.targetNode.index - b.targetNode.index);
  for (const link of ribbons) {
    const source = link.sourceNode, target = link.targetNode;
    const x1 = source.x + nodeWidth, x2 = target.x, mid = (x1 + x2) / 2;
    const y1 = source.outOffset, y2 = target.inOffset;
    const band = size(link.value);
    source.outOffset += band;
    target.inOffset += band;
    link.band = band;
    link.y1 = y1;
    link.y2 = y2;
    link.path = `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2} L${x2},${y2 + band} C${mid},${y2 + band} ${mid},${y1 + band} ${x1},${y1 + band} Z`;
  }
  return { width, height, nodeWidth, columns: ordered, ribbons };
}
