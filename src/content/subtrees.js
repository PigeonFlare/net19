export function subtreeRoots(nodes) {
  const roots = [];
  next: for (const node of nodes) {
    if (!node.isConnected) continue;
    if (nodes.size > 1) {
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        if (nodes.has(parent)) continue next;
      }
    }
    roots.push(node);
  }
  return roots;
}
