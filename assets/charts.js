/* Shared presentation for analytics, report-builder and dashboard charts. */
(() => {
    if (!window.Chart) return;
    const family = '"Geist", "Inter", -apple-system, BlinkMacSystemFont, sans-serif';
    const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
    const number = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
    const circularTypes = new Set(["doughnut", "pie", "polarArea"]);
    const totalLabels = { aiSentimentChart: "Conversations", humanReasonsChart: "Rated outcomes", ticketStatusChart: "Tickets" };
    const legendStyle = document.createElement("style");
    legendStyle.textContent = `
      .chart-header:has(.volume-header-legend) { display:flex; flex-wrap:wrap; align-items:flex-start; justify-content:space-between; gap:12px 20px; }
      .volume-header-legend { display:flex; flex-wrap:wrap; align-items:center; gap:6px 14px; margin-left:auto; padding-top:2px; }
      .volume-header-legend button { display:inline-flex; align-items:center; gap:6px; padding:3px 0; border:0; background:transparent; color:var(--text-muted); font:inherit; font-size:12px; line-height:18px; cursor:pointer; border-radius:3px; }
      .volume-header-legend button:focus-visible { outline:2px solid var(--accent); outline-offset:3px; }
      .volume-header-legend button[aria-pressed="false"] { opacity:.5; text-decoration:line-through; }
      .volume-header-legend i { width:9px; height:9px; border-radius:50%; flex:none; }
    `;
    document.head.append(legendStyle);
    function volumeLegend(chart) {
        if (chart.canvas.id !== "aiTrendChart") return;
        const header = chart.canvas.closest(".chart-card")?.querySelector(".chart-header");
        if (!header) return;
        let legend = header.querySelector(".volume-header-legend");
        if (!legend) { legend = document.createElement("div"); legend.className = "volume-header-legend"; legend.setAttribute("role", "group"); legend.setAttribute("aria-label", "Conversation volume series"); header.append(legend); }
        chart.data.datasets.forEach((dataset, index) => {
            let button = legend.children[index];
            if (!button) {
                button = document.createElement("button"); button.type = "button";
                const dot = document.createElement("i"); dot.setAttribute("aria-hidden", "true");
                button.append(dot, document.createElement("span")); legend.append(button);
            }
            button.onclick = () => { chart.setDatasetVisibility(index, !chart.isDatasetVisible(index)); chart.update(); };
            button.setAttribute("aria-pressed", String(chart.isDatasetVisible(index)));
            button.lastChild.textContent = dataset.label;
            button.firstChild.style.background = Array.isArray(dataset.backgroundColor) ? dataset.backgroundColor[0] : dataset.backgroundColor;
        });
        while (legend.children.length > chart.data.datasets.length) legend.lastChild.remove();
    }
    function polish(chart) {
        const options = chart.config.options;
        const light = document.documentElement.dataset.theme === "light";
        const text = light ? "#64748b" : "#a6b4c3";
        const strong = light ? "#23313f" : "#edf2f7";
        const grid = light ? "rgba(100,116,139,.12)" : "rgba(148,163,184,.12)";
        const surface = light ? "#ffffff" : "#17211d";
        const fontSize = ({ small: 11, default: 12, large: 13, xlarge: 14 })[document.documentElement.dataset.textSize] || 12;
        const circular = circularTypes.has(chart.config.type);
        options.layout ||= {};
        options.layout.padding = { top: 8, right: 8, bottom: 4, left: 0 };
        options.animation = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? false : { duration: 280 };
        if (!circular) options.interaction = { ...options.interaction, mode: "index", intersect: false };
        options.plugins ||= {};
        const legend = options.plugins.legend === false ? false : (options.plugins.legend ||= {});
        if (legend && legend !== false) {
            legend.position = circular ? "bottom" : "top";
            legend.align = circular ? "center" : "start";
            legend.labels ||= {};
            Object.assign(legend.labels, { color: text, usePointStyle: true, pointStyle: "circle", boxWidth: 7, boxHeight: 7, padding: 18, font: { family, size: fontSize, weight: "500" } });
        }
        if (chart.canvas.id === "aiTrendChart" && legend) legend.display = false;
        if (legend && totalLabels[chart.canvas.id]) {
            legend.labels.generateLabels = instance => {
                const dataset = instance.data.datasets[0];
                const labels = Chart.overrides.doughnut.plugins.legend.labels.generateLabels(instance);
                if (!dataset || instance.data.labels.length !== dataset.data.length) return labels;
                return labels.map(item => ({ ...item, text: `${item.text}  ${number.format(Number(dataset.data[item.index]) || 0)}` }));
            };
        }
        if (options.plugins.tooltip !== false) {
            const tooltip = options.plugins.tooltip ||= {};
            Object.assign(tooltip, {
                backgroundColor: light ? "#1e293b" : "#edf2f7", titleColor: light ? "#ffffff" : "#1e293b",
                bodyColor: light ? "#e2e8f0" : "#334155", borderColor: light ? "#334155" : "#cbd5e1",
                borderWidth: 1, cornerRadius: 8, padding: 12, titleMarginBottom: 8, bodySpacing: 6,
                boxWidth: 7, boxHeight: 7, boxPadding: 5, usePointStyle: true,
                titleFont: { family, size: fontSize + 1, weight: "600" }, bodyFont: { family, size: fontSize },
                caretSize: 5, caretPadding: 8
            });
            tooltip.callbacks ||= {};
            if (!tooltip.callbacks.label) tooltip.callbacks.label = context => {
                const value = circular ? Number(context.raw) : Number(context.parsed[context.chart.options.indexAxis === "y" ? "x" : "y"]);
                if (!Number.isFinite(value)) return context.formattedValue;
                const label = circular ? context.label : context.dataset.label;
                let result = `${label ? `${label}: ` : ""}${number.format(value)}`;
                if (circular && context.chart.config.type !== "polarArea") {
                    const total = context.dataset.data.reduce((sum, item, index) => sum + (context.chart.getDataVisibility(index) ? Number(item) || 0 : 0), 0);
                    if (total > 0) result += ` · ${number.format(value / total * 100)}%`;
                }
                return result;
            };
        }
        if (!circular) Object.entries(options.scales || {}).forEach(([id, scale]) => {
            if (scale.display === false) return;
            const horizontal = (scale.axis || id.charAt(0)) === "x";
            scale.border = { ...scale.border, display: false };
            scale.grid = { ...scale.grid, color: grid, drawTicks: false, display: !horizontal };
            scale.ticks ||= {};
            Object.assign(scale.ticks, { color: text, padding: 10, maxRotation: 0, minRotation: 0, autoSkip: true, font: { family, size: fontSize } });
            if (!horizontal) {
                scale.ticks.maxTicksLimit = 5;
                if (!scale.ticks.callback) scale.ticks.callback = value => Math.abs(Number(value)) >= 1000 ? compact.format(Number(value)) : value;
            } else scale.ticks.maxTicksLimit = 8;
        });
        chart.data.datasets.forEach(dataset => {
            const type = dataset.type || chart.config.type;
            if (type === "bar") Object.assign(dataset, { borderWidth: 0, borderRadius: 3, maxBarThickness: 28, categoryPercentage: .7, barPercentage: .8 });
            if (type === "line") {
                Object.assign(dataset, { borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, pointHitRadius: 14, pointHoverBorderWidth: 2, pointHoverBorderColor: surface, tension: .25 });
                if (dataset.fill === true && /^#[0-9a-f]{6}$/i.test(dataset.borderColor)) dataset.backgroundColor = `${dataset.borderColor}${light ? "10" : "18"}`;
            }
            if (type === "doughnut" || type === "pie") Object.assign(dataset, { borderWidth: 3, borderColor: surface, hoverOffset: 4, borderRadius: 2 });
        });
        if (chart.config.type === "doughnut") options.cutout = "74%";
        chart.$presentation = { strong, text, family };
    }
    Chart.register({
        id: "novaraPresentation",
        beforeInit: polish,
        beforeUpdate: polish,
        afterUpdate(chart) {
            volumeLegend(chart);
            const card = chart.canvas.closest(".chart-card, .ticket-status-card, .dashboard-widget, .report-preview-card");
            const title = card?.querySelector(".chart-title, .panel-title, .dashboard-widget-title strong, h3")?.textContent.trim() || "Data chart";
            const dataset = chart.data.datasets[0];
            const summary = circularTypes.has(chart.config.type) && dataset
                ? (chart.data.labels || []).slice(0, 12).map((label, index) => `${label}: ${dataset.data[index] ?? "unavailable"}`).join(", ")
                : `${chart.data.labels?.length || 0} data points. ${chart.data.datasets.map(item => item.label).filter(Boolean).join(", ")}`;
            chart.canvas.setAttribute("role", "img");
            chart.canvas.setAttribute("aria-label", `${title}. ${summary}`);
        },
        afterDraw(chart) {
            const label = totalLabels[chart.canvas.id];
            if (!label || chart.config.type !== "doughnut") return;
            const dataset = chart.data.datasets[0];
            const labels = chart.data.labels || [];
            if (!dataset || labels.length !== dataset.data.length || labels.some(item => /^no\b/i.test(String(item)))) return;
            const visible = dataset.data.filter((_, index) => chart.getDataVisibility(index));
            const total = visible.reduce((sum, value) => sum + (Number(value) || 0), 0);
            const arc = chart.getDatasetMeta(0).data.find((_, index) => chart.getDataVisibility(index));
            if (!arc || !total || arc.innerRadius < 35) return;
            const ctx = chart.ctx, appearance = chart.$presentation;
            ctx.save(); ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.fillStyle = appearance.strong;
            const size = Math.min(28, arc.innerRadius * .42);
            ctx.font = `600 ${size}px ${family}`;
            const value = compact.format(total);
            if (ctx.measureText(value).width < arc.innerRadius * 1.6) ctx.fillText(value, arc.x, arc.y - 9);
            ctx.fillStyle = appearance.text; ctx.font = `400 ${Math.min(11, arc.innerRadius * .17)}px ${family}`;
            ctx.fillText(visible.length < dataset.data.length ? "Visible total" : label, arc.x, arc.y + 15); ctx.restore();
        }
    });
})();
