const GROUP_COLORS = {
  Session: '#00f2fe',
  Repository: '#a855f7',
  Commit: '#22c55e',
  File: '#38bdf8',
  Decision: '#f59e0b'
};

async function refreshContext(focusFile = null) {
  const url = focusFile
    ? `/api/context/lia-context-graph?focus_file=${encodeURIComponent(focusFile)}`
    : '/api/context/lia-context-graph';
  const res = await fetch(url);
  const data = await res.json();
  document.getElementById('prompt-box').textContent = data.prompt_context;
  return data;
}

async function initGraph() {
  const container = document.getElementById('network');

  if (typeof vis === 'undefined') {
    container.innerHTML = '<p style="padding:100px 24px;color:#f59e0b;">vis-network library could not be loaded (check internet connection).</p>';
    return;
  }

  const res = await fetch('/api/graph');
  const data = await res.json();

  const nodes = new vis.DataSet(data.nodes.map(n => ({
    id: n.id,
    label: n.label.length > 28 ? n.label.slice(0, 25) + '...' : n.label,
    color: { background: GROUP_COLORS[n.group] || '#64748b', border: '#0f172a' },
    font: { color: '#f8fafc', size: 12 },
    shape: n.group === 'Decision' ? 'diamond' : 'dot',
    size: n.group === 'Repository' ? 24 : 16,
    raw: n
  })));

  const edges = new vis.DataSet(data.links.map(l => ({
    from: l.source,
    to: l.target,
    label: l.type,
    arrows: 'to',
    color: { color: '#334155', highlight: '#00f2fe' },
    font: { color: '#94a3b8', size: 10, strokeWidth: 0 }
  })));

  const network = new vis.Network(container, { nodes, edges }, {
    physics: {
      stabilization: { iterations: 150 },
      barnesHut: { gravitationalConstant: -3500 }
    },
    interaction: { hover: true }
  });

  network.on('click', async params => {
    if (!params.nodes.length) return;
    const node = nodes.get(params.nodes[0]).raw;
    let extraHtml = '';

    if (node.group === 'File') {
      const ctx = await refreshContext(node.raw_id);
      const br = ctx.blast_radius;
      const coupled = br.coupled_files.map(c => `${c.file} (${c.co_commits}x)`).join(', ') || 'None yet';
      const decs = br.active_decisions.map(d => d.title).join(', ') || 'None';
      extraHtml = `
        <hr style="border-color:#1b283c;margin:8px 0"/>
        <strong>Co-modified Files:</strong> ${coupled}<br/>
        <strong>Active Guardrails:</strong> ${decs}
      `;
    } else {
      await refreshContext(null);
    }

    document.getElementById('node-details').innerHTML = `
      <strong>Type:</strong> ${node.group}<br/>
      <strong>ID:</strong> <code>${node.raw_id}</code><br/>
      <strong>Label:</strong> ${node.label}<br/>
      <strong>Metadata:</strong> ${node.meta || 'N/A'}
      ${extraHtml}
    `;
  });

  await refreshContext();
}

async function runCypher() {
  const query = document.getElementById('cypher-input').value;
  const out = document.getElementById('cypher-output');
  const res = await fetch('/api/cypher', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query })
  });
  const data = await res.json();
  out.textContent = JSON.stringify(data, null, 2);
}

document.getElementById('btn-run-cypher').addEventListener('click', runCypher);
initGraph();