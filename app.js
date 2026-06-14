const state = { reports: [], rows: [], goals: [] };

const FIELD_ALIASES = {
  spend: ['spend', 'cost', '花费', '广告花费', '支出'],
  sales: ['sales', '7 day total sales', '14 day total sales', '销售额', '收入'],
  orders: ['orders', 'purchases', '7 day total orders', '订单', '购买量'],
  clicks: ['clicks', '点击量', '点击'],
  impressions: ['impressions', '展示量', '曝光'],
  campaign: ['campaign', 'campaign name', '广告活动', '广告活动名称'],
  keyword: ['keyword', 'customer search term', 'search term', 'targeting', '关键词', '搜索词', '投放'],
};

const $ = (selector) => document.querySelector(selector);
const messages = $('#messages');
const fileInput = $('#fileInput');
const dropZone = $('#dropZone');
const summaryGrid = $('#summaryGrid');
const goalsList = $('#goalsList');

fileInput.addEventListener('change', (event) => handleFiles(event.target.files));
$('#generateGoalsBtn').addEventListener('click', renderGoals);
$('#runAnalysisBtn').addEventListener('click', runAnalysis);
$('#resetBtn').addEventListener('click', () => location.reload());
['dragenter', 'dragover'].forEach((name) => dropZone.addEventListener(name, (event) => {
  event.preventDefault();
  dropZone.classList.add('dragover');
}));
['dragleave', 'drop'].forEach((name) => dropZone.addEventListener(name, (event) => {
  event.preventDefault();
  dropZone.classList.remove('dragover');
}));
dropZone.addEventListener('drop', (event) => handleFiles(event.dataTransfer.files));

async function handleFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  addMessage('user', `已上传 ${files.length} 个广告报告：${files.map((file) => escapeHtml(file.name)).join('、')}`);

  const parsedReports = await Promise.all(files.map(parseFile));
  state.reports.push(...parsedReports);
  state.rows = state.reports.flatMap((report) => report.rows.map((row) => ({ ...row, __report: report.name })));

  renderSummary();
  renderGoals();
  $('#generateGoalsBtn').disabled = false;
  $('#runAnalysisBtn').disabled = false;
  $('#statusPill').textContent = `已载入 ${state.rows.length} 行`;
  addMessage('assistant', buildUploadReply(parsedReports));
}

function parseFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const text = String(reader.result || '').replace(/^\uFEFF/, '');
      const delimiter = detectDelimiter(text);
      const matrix = parseDelimited(text, delimiter);
      const headers = (matrix.shift() || []).map((header) => header.trim());
      const rows = matrix.filter((row) => row.some(Boolean)).map((row) => normalizeRow(headers, row));
      resolve({ name: file.name, delimiter, headers, rows });
    };
    reader.readAsText(file);
  });
}

function detectDelimiter(text) {
  const sample = text.split(/\r?\n/).slice(0, 5).join('\n');
  const candidates = [',', '\t', ';', '|'];
  return candidates.map((delimiter) => [delimiter, (sample.match(new RegExp(escapeRegExp(delimiter), 'g')) || []).length])
    .sort((a, b) => b[1] - a[1])[0][0];
}

function parseDelimited(text, delimiter) {
  const rows = [];
  let cell = '', row = [], quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i], next = text[i + 1];
    if (char === '"' && quoted && next === '"') { cell += '"'; i += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === delimiter && !quoted) { row.push(cell); cell = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && next === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function normalizeRow(headers, row) {
  const raw = Object.fromEntries(headers.map((header, index) => [header, row[index] || '']));
  const normalized = { __raw: raw };
  Object.keys(FIELD_ALIASES).forEach((key) => {
    const header = headers.find((candidate) => FIELD_ALIASES[key].includes(candidate.trim().toLowerCase()));
    normalized[key] = header ? raw[header] : '';
  });
  return normalized;
}

function metrics(rows = state.rows) {
  const sum = (key) => rows.reduce((total, row) => total + toNumber(row[key]), 0);
  const spend = sum('spend'), sales = sum('sales'), clicks = sum('clicks'), impressions = sum('impressions'), orders = sum('orders');
  return { spend, sales, clicks, impressions, orders, acos: safeDivide(spend, sales), roas: safeDivide(sales, spend), ctr: safeDivide(clicks, impressions), cvr: safeDivide(orders, clicks), cpc: safeDivide(spend, clicks) };
}

function renderSummary() {
  const data = metrics();
  const cards = [
    ['总花费', money(data.spend), `${state.reports.length} 个报告`], ['广告销售额', money(data.sales), `ROAS ${format(data.roas)}`],
    ['ACOS', percent(data.acos), data.acos > 0.35 ? '需要重点优化' : '表现健康'], ['点击量', integer(data.clicks), `CTR ${percent(data.ctr)}`],
    ['展示量', integer(data.impressions), '覆盖规模'], ['订单量', integer(data.orders), `CVR ${percent(data.cvr)}`],
    ['平均 CPC', money(data.cpc), '点击成本'], ['数据行数', integer(state.rows.length), '已合并分析'],
  ];
  summaryGrid.innerHTML = cards.map(([label, value, hint]) => `<article class="metric-card"><span>${label}</span><strong>${value}</strong><small>${hint}</small></article>`).join('');
}

function renderGoals() {
  const data = metrics();
  state.goals = [
    data.acos > 0.35 ? '定位高花费、高 ACOS 的广告活动 / 关键词，并提出降本建议。' : '识别低 ACOS、高 ROAS 的优质投放对象，用于扩量。',
    '找出有点击无订单或低转化的搜索词，生成否词与预算控制建议。',
    '分析 CPC、CTR、CVR 漏斗，判断问题主要来自曝光、点击还是转化。',
    '按广告活动或关键词汇总表现，输出可复制的优化优先级。',
  ];
  goalsList.classList.remove('empty');
  goalsList.innerHTML = state.goals.map((goal, index) => `<label class="goal-item"><input type="checkbox" checked data-goal="${index}"><span>${goal}</span></label>`).join('');
}

function runAnalysis() {
  const selected = [...document.querySelectorAll('[data-goal]:checked')].map((input) => state.goals[Number(input.dataset.goal)]);
  const customGoal = $('#customGoal').value.trim();
  const goals = customGoal ? [...selected, customGoal] : selected;
  addMessage('user', `执行分析目标：${escapeHtml(goals.join('；'))}`);
  addMessage('assistant', buildAnalysis(goals));
}

function buildUploadReply(reports) {
  const names = reports.map((report) => `${escapeHtml(report.name)}（${report.rows.length} 行，${report.headers.length} 列）`).join('<br>');
  return `<h2>报告已解析完成</h2><p>${names}</p><p>我已自动识别并合并花费、销售额、订单、点击、展示、广告活动、关键词 / 搜索词等常见字段。你可以直接执行系统生成的分析目标，也可以添加自定义目标。</p>`;
}

function buildAnalysis(goals) {
  const data = metrics();
  const grouped = groupByEntity();
  const waste = grouped.filter((item) => item.spend > 0 && item.orders === 0).slice(0, 8);
  const winners = grouped.filter((item) => item.sales > 0).sort((a, b) => b.roas - a.roas).slice(0, 8);
  return `<h2>分析结果</h2>
    <p><strong>整体表现：</strong>花费 ${money(data.spend)}，销售额 ${money(data.sales)}，ACOS ${percent(data.acos)}，ROAS ${format(data.roas)}，CTR ${percent(data.ctr)}，CVR ${percent(data.cvr)}。</p>
    <p><strong>目标覆盖：</strong>${goals.length ? goals.join('；') : '未选择目标，已执行默认健康度分析。'}</p>
    <ul>${recommendations(data).map((item) => `<li>${item}</li>`).join('')}</ul>
    ${table('高潜力对象', winners)}${table('疑似浪费对象', waste)}`;
}

function groupByEntity() {
  const map = new Map();
  state.rows.forEach((row) => {
    const key = row.keyword || row.campaign || row.__report || '未命名对象';
    const item = map.get(key) || { name: key, spend: 0, sales: 0, clicks: 0, impressions: 0, orders: 0 };
    ['spend', 'sales', 'clicks', 'impressions', 'orders'].forEach((field) => { item[field] += toNumber(row[field]); });
    map.set(key, item);
  });
  return [...map.values()].map((item) => ({ ...item, acos: safeDivide(item.spend, item.sales), roas: safeDivide(item.sales, item.spend) })).sort((a, b) => b.spend - a.spend);
}

function recommendations(data) {
  const tips = [];
  if (data.acos > 0.35) tips.push('ACOS 偏高：优先降低高花费低转化对象的竞价，并将预算迁移到高 ROAS 对象。');
  if (data.ctr < 0.003) tips.push('CTR 偏低：检查主图、标题相关性与关键词匹配方式，暂停弱相关广泛匹配词。');
  if (data.cvr < 0.05) tips.push('CVR 偏低：优化详情页、价格、优惠券和评价，同时为有点击无订单搜索词添加否定。');
  if (!tips.length) tips.push('整体漏斗较健康：建议围绕高 ROAS 对象增加预算，并测试更高竞价获取更多展示。');
  tips.push('建议每周复盘搜索词报告，将新增转化词加入精准匹配，将持续浪费词加入否定精准。');
  return tips;
}

function table(title, rows) {
  if (!rows.length) return `<p><strong>${title}：</strong>当前数据未发现符合条件的对象。</p>`;
  return `<div class="table-wrap"><h3>${title}</h3><table><thead><tr><th>对象</th><th>花费</th><th>销售额</th><th>订单</th><th>ROAS</th><th>ACOS</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${escapeHtml(row.name)}</td><td>${money(row.spend)}</td><td>${money(row.sales)}</td><td>${integer(row.orders)}</td><td>${format(row.roas)}</td><td>${percent(row.acos)}</td></tr>`).join('')}</tbody></table></div>`;
}

function addMessage(role, html) {
  const article = document.createElement('article');
  article.className = `message ${role}`;
  article.innerHTML = `<div class="avatar">${role === 'user' ? '你' : 'AI'}</div><div class="bubble">${html}</div>`;
  messages.appendChild(article);
  article.scrollIntoView({ behavior: 'smooth', block: 'end' });
}

function toNumber(value) { return Number(String(value || '').replace(/[$,%\s,]/g, '')) || 0; }
function safeDivide(a, b) { return b ? a / b : 0; }
function money(value) { return `$${format(value)}`; }
function percent(value) { return `${format(value * 100)}%`; }
function integer(value) { return Math.round(value).toLocaleString('en-US'); }
function format(value) { return Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
function escapeRegExp(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function escapeHtml(value) { return String(value).replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char])); }
