const format = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });

function escapeHtml(value) {
  const entity = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value).replace(/[&<>"']/g, (character) => entity[character]);
}

function trafficLine(kind, row) {
  const amount = (field) => format.format(Number(row[field] ?? 0));
  if (kind === 'line') {
    return `${amount('departures')} 班 · 上车 ${amount('boarded')} 人次 · 满载 ${amount('denied')} 人次 · 通勤迟到 ${amount('lateCommuters')} 人次 · 维护 ${amount('maintenance')} 元`;
  }
  const delay = row.vehicles ? `${format.format(row.waitingSteps / row.vehicles / 2)} 分钟` : '暂无样本';
  return `货车 ${amount('freightTrips')} 趟 · 平均等待 ${delay} · 噪声 ${amount('households')} 户 · 维护分摊 ${amount('maintenance')} 元`;
}

function reduceDays(kind, days) {
  const sums = {};
  const fields = kind === 'line' ? ['departures', 'boarded', 'denied', 'lateCommuters', 'maintenance']
    : ['freightTrips', 'vehicles', 'waitingSteps', 'households', 'maintenance'];
  for (const field of fields) sums[field] = days.reduce((total, row) => total + Number(row[field] ?? 0), 0) / days.length;
  return sums;
}

function describeComparison({ comparison, kind }) {
  if (!comparison) return '';
  const { marks, before, after } = comparison;
  const changes = marks.map(({ day, operation }) => `第 ${Number(day)} 天 ${escapeHtml(operation)}`).join('，');
  const beforeLabel = before.length === 3 ? `前三日均值 · ${trafficLine(kind, reduceDays(kind, before))}` : `改造前样本 ${before.length}/3 日`;
  const afterLabel = after.length === 3 ? `后三日均值 · ${trafficLine(kind, reduceDays(kind, after))}` : `改造后已记录 ${after.length}/3 日`;
  const last = after.at(-1);
  const baseline = before.at(-1) ?? marks[0];
  const changesDuringPeriod = [];
  if (last && baseline && last.population !== baseline.population) changesDuringPeriod.push(`人口由 ${Number(baseline.population)} 增减至 ${Number(last.population)}`);
  if (last && baseline && last.factories !== baseline.factories) changesDuringPeriod.push(`在营工厂由 ${Number(baseline.factories)} 增减至 ${Number(last.factories)}`);
  return `<p>${changes}</p><p>${beforeLabel}</p><p>${afterLabel}</p>${changesDuringPeriod.length ? `<p>同期${changesDuringPeriod.join('，')}</p>` : ''}`;
}

export function trafficReport(record, label) {
  if (!record) return '';
  const { kind } = record;
  const today = record.retiredDay === null ? `<p>今日 · ${trafficLine(kind, record.today)}</p>` : '';
  const days = record.days.slice().reverse().map((row) => `<p>第 ${Number(row.day)} 天 · ${trafficLine(kind, row)}</p>`).join('');
  return `<details class="traffic-report" data-traffic-id="${kind}-${Number(record.id)}">
    <summary>${escapeHtml(label)}</summary>${today}${days || '<p>暂无完整日报</p>'}${describeComparison(record)}</details>`;
}

export function replaceTrafficReports(element, html) {
  const expanded = new Set([...element.querySelectorAll('[data-traffic-id][open]')].map((report) => report.dataset.trafficId));
  element.innerHTML = html;
  for (const report of element.querySelectorAll('[data-traffic-id]')) report.open = expanded.has(report.dataset.trafficId);
}
