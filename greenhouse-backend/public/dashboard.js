const socket = io();
const cardsEl = document.getElementById('cards');

const latest = {};

function createEl(tag, attrs, children) {
    const el = document.createElement(tag);
    if (attrs) {
        for (const [key, val] of Object.entries(attrs)) {
            if (key === 'className') el.className = val;
            else el.setAttribute(key, val);
        }
    }
    if (children) {
        for (const child of children) {
            if (typeof child === 'string') {
                el.appendChild(document.createTextNode(child));
            } else {
                el.appendChild(child);
            }
        }
    }
    return el;
}

function renderCards() {
    cardsEl.replaceChildren();
    for (const r of Object.values(latest)) {
        const status = createEl('span', { className: 'status' });
        const h3 = createEl('h3', null, [status, r.node]);

        const tempVal = r.temp_c != null ? `${r.temp_c} \u00B0C` : 'N/A';
        const humVal = r.humidity_pct != null ? `${r.humidity_pct}%` : 'N/A';

        const pTemp = createEl('p', null, [
            'Temp: ',
            createEl('strong', null, [tempVal])
        ]);
        const pHum = createEl('p', null, [
            'Humidity: ',
            createEl('strong', null, [humVal])
        ]);
        const pSoil = createEl('p', null, [
            'Soil: ',
            createEl('strong', null, [`${r.soil_pct}%`])
        ]);

        const card = createEl('div', { className: 'card' }, [h3, pTemp, pHum, pSoil]);
        cardsEl.appendChild(card);
    }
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

const history = {};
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
