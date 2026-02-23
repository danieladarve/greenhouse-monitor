const socket = io();
const cardsEl = document.getElementById('cards');

// Track latest reading per node for the cards
const latest = {};

function renderCards() {
    cardsEl.innerHTML = Object.values(latest).map(r => `
        <div class="card">
            <h3><span class="status"></span>${r.node}</h3>
            <p>Temp: <strong>${r.temp_c} &deg;C</strong></p>
            <p>Humidity: <strong>${r.humidity_pct}%</strong></p>
            <p>Soil: <strong>${r.soil_pct}%</strong></p>
        </div>
    `).join('');
}

// Charts
const tempChart = new Chart(document.getElementById('tempChart'), {
    type: 'line',
    data: { labels: [], datasets: [] },
    options: {
        animation: false,
        responsive: true,
        plugins: { legend: { labels: { color: '#94a3b8' } } },
        scales: {
            x: { ticks: { color: '#64748b', maxTicksLimit: 20 }, grid: { color: '#1e293b' } },
            y: { title: { display: true, text: 'Celsius', color: '#94a3b8' }, ticks: { color: '#64748b' }, grid: { color: '#334155' } }
        }
    }
});

const soilChart = new Chart(document.getElementById('soilChart'), {
    type: 'line',
    data: { labels: [], datasets: [] },
    options: {
        animation: false,
        responsive: true,
        plugins: { legend: { labels: { color: '#94a3b8' } } },
        scales: {
            x: { ticks: { color: '#64748b', maxTicksLimit: 20 }, grid: { color: '#1e293b' } },
            y: { title: { display: true, text: '% Moisture', color: '#94a3b8' }, ticks: { color: '#64748b' }, min: 0, max: 100, grid: { color: '#334155' } }
        }
    }
});

const history = {}; // { node_id: [readings] }
const MAX_POINTS = 120;
const colors = ['#22c55e', '#3b82f6', '#f59e0b'];

function updateCharts() {
    const nodes = Object.keys(history);
    tempChart.data.datasets = nodes.map((n, i) => ({
        label: n, data: history[n].map(r => r.temp_c), borderColor: colors[i % colors.length], fill: false, tension: 0.3
    }));
    tempChart.data.labels = history[nodes[0]]?.map(r => r.created_at || '') || [];
    tempChart.update();

    soilChart.data.datasets = nodes.map((n, i) => ({
        label: n, data: history[n].map(r => r.soil_pct), borderColor: colors[i % colors.length], fill: false, tension: 0.3
    }));
    soilChart.data.labels = tempChart.data.labels;
    soilChart.update();
}

socket.on('reading', (r) => {
    r.created_at = new Date().toLocaleTimeString();
    latest[r.node] = r;
    if (!history[r.node]) history[r.node] = [];
    history[r.node].push(r);
    if (history[r.node].length > MAX_POINTS) history[r.node].shift();
    renderCards();
    updateCharts();
});

// Initial load
fetch('/api/latest').then(r => r.json()).then(rows => {
    rows.forEach(r => { latest[r.node] = r; });
    renderCards();
});
