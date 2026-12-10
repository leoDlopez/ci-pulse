(() => {
    "use strict";
    // CI Pulse: the open pull requests of up to eight repositories, each with what it waits on, and the builds that
    // run after a merge. Three counts on top answer the three questions: what needs me, what can I merge, what can I
    // deploy. A tap on a pull request or a build opens it on GitHub; a tap on a count filters the list.
    const $ = id => document.getElementById(id);
    const C = window.CiPulseCore, G = window.CiPulseGitHub;
    const setting = n => (typeof window[n] !== "undefined" && window[n] !== null ? String(window[n]) : "");
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const icon = id => `<svg class="ic ic-${id}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
    const DAY = 86400000;

    // Look of each state: icon and colour role. Roles map to the Style's palette in style.css.
    const LOOK = {
        failed: ["x", "bad"], error: ["alert", "bad"], review: ["eye", "accent"], ready: ["merge", "ok"],
        running: ["spin", "run"], queued: ["clock", "run"], approval: ["clock", "run"], blocked: ["lock", "muted"],
        passed: ["check", "muted"], noci: ["dash", "muted"], draft: ["draft", "dim"], unknown: ["alert", "dim"],
        // builds after merge
        building: ["spin", "run"], pending: ["clock", "run"], cancelled: ["dash", "dim"], none: ["dash", "dim"]
    };
    const DLOOK = { ...LOOK, ready: ["box", "ok"] };
    const HEADLINE = { building: "Building", pending: "Waiting", ready: "Image ready", failed: "Build failed", error: "Check settings",
        passed: "Workflow passed", cancelled: "Cancelled", none: "No runs yet" };

    function settings() {
        const r = C.parseRepos(setting("ciRepos")), t = C.parseTokens(setting("ciToken")), w = C.parseWatches(setting("ciDeploy"));
        const user = setting("ciUser").trim();
        const errors = [...r.errors, ...w.errors, ...t.errors];
        if (user && !/^[A-Za-z0-9-]{1,39}$/.test(user)) errors.push(`GitHub user: “${user.slice(0, 40)}” is not a user name.`);
        return { repos: r.repos, tokens: t, watches: w.watches, user: /^[A-Za-z0-9-]{1,39}$/.test(user) ? user : "", errors };
    }

    // ---------- Memory: pull requests seen and opened, and the last state of each ----------
    const store = WidgetRuntime.storage("ci-pulse");
    let memory = store.read();
    if (!memory || typeof memory !== "object") memory = {};
    for (const k of ["seen", "opened", "last"]) if (!memory[k] || typeof memory[k] !== "object") memory[k] = {};
    const save = () => store.write(memory);

    /** New: appeared after the first look, less than a day ago, not opened from the widget since. */
    function remember(repo, prs) {
        const before = memory.seen[repo], now = Date.now(), seen = {}, numbers = prs.map(p => p.number);
        for (const n of numbers) seen[n] = before ? (before[n] !== undefined ? before[n] : now) : 0;
        memory.seen[repo] = seen;
        memory.opened[repo] = (Array.isArray(memory.opened[repo]) ? memory.opened[repo] : []).filter(n => numbers.includes(n));
        for (const p of prs) {
            p.isNew = seen[p.number] > 0 && now - seen[p.number] < DAY && !memory.opened[repo].includes(p.number);
            // A change of state since the last poll lifts the pull request inside its rank and flashes it once.
            const key = `${repo}#${p.number}`, last = memory.last[key];
            p.changed = !!last && last.s !== p.status;
            p.changedAt = p.changed ? now : last ? last.at : 0;
            memory.last[key] = { s: p.status, at: p.changedAt };
        }
    }
    function forget(repos) {
        const keep = new Set(repos.map(r => r.toLowerCase()));
        for (const k of ["seen", "opened"]) for (const r of Object.keys(memory[k])) if (!keep.has(r.toLowerCase())) delete memory[k][r];
        for (const key of Object.keys(memory.last)) if (!keep.has(key.split("#")[0].toLowerCase())) delete memory.last[key];
    }

    // ---------- Model ----------
    const why = (e, repo, hasToken) => {
        if (e && e.graph) return e.graph === "NOT_FOUND" ? [`${repo} not found`, "Check the name, and that this owner's token can read it"]
            : e.graph === "FORBIDDEN" ? [`No access to ${repo}`, "Give this owner's token read access to Pull requests and Actions"]
                : e.rateLimited ? [`${repo}: rate limited`, "Trying again shortly"] : [`${repo}: GitHub error`, "Trying again shortly"];
        if (e && e.status === 401) return [`GitHub refused the token for ${repo.split("/")[0]}`, "It may have expired: create a new read-only token"];
        if (e && e.status === 404) return [`${repo} not found`, hasToken ? "Check the name and the token's access" : "Private repositories need a token for their owner"];
        if (e && e.rateLimited) return [`${repo}: rate limited`, hasToken ? "Trying again shortly" : "A read-only token raises the limit"];
        // GitHub answered with another refusal: 403 is what an organization sends when it blocks fine-grained
        // tokens or has not approved this one yet.
        if (e && e.status === 403) return [`GitHub denied access to ${repo}`, "The organization may block this token or not have approved it yet"];
        if (e && e.status) return [`${repo}: GitHub answered ${e.status}`, "Trying again shortly"];
        return [`${repo}: no connection to GitHub`, "Check the network, and that iCUE lets CI Pulse use api.github.com"];
    };
    const good = new Map();
    // After a push to a base branch, GitHub answers UNKNOWN for a pull request's merge state while it computes it
    // again, usually for a minute or two. Meanwhile the last state GitHub gave for that pull request is kept.
    const lastMerge = new Map();
    const steadyMerge = prs => {
        const seen = new Set();
        const out = prs.map(p => {
            seen.add(p.url);
            const m = String(p.merge || "").toUpperCase();
            if (m && m !== "UNKNOWN") { lastMerge.set(p.url, m); return p; }
            return m === "UNKNOWN" && lastMerge.has(p.url) ? { ...p, merge: lastMerge.get(p.url) } : p;
        });
        return { out, seen };
    };
    function model(cfg, results, deploys, elsewhere) {
        const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
        const prs = [], problems = cfg.errors.map(text => {
            const at = text.indexOf(": ");
            return { kind: "error", title: cap(at < 0 ? text : text.slice(at + 2)), sub: at < 0 ? "Settings" : `Settings · ${text.slice(0, at)}`, url: "" };
        });
        let merge = true;
        const current = new Set();
        for (const r of results) {
            let data = r;
            if (r.failure) {
                const [title, sub] = why(r.failure, r.repo, !!cfg.tokens.for(r.repo.split("/")[0]));
                problems.push({ kind: "error", title, sub, url: `https://github.com/${r.repo}` });
                data = good.get(r.repo.toLowerCase());
                if (!data) continue;
            } else good.set(r.repo.toLowerCase(), r);
            if (!r.failure && r.partial && r.partial.length) problems.push({ kind: "error", title: `The token cannot read all of ${C.short(r.repo)}`,
                sub: `GitHub: ${r.partial[0]}`, url: `https://github.com/${r.repo}` });
            if (!data.merge) merge = false;
            const steady = steadyMerge(data.prs);
            steady.seen.forEach(u => current.add(u));
            const list = steady.out.map(p => ({ ...p, ...C.classify(p) }));
            remember(data.repo, list);
            prs.push(...list);
        }
        for (const u of [...lastMerge.keys()]) if (!current.has(u)) lastMerge.delete(u);
        prs.sort(C.order);
        return { prs, problems, deploys, elsewhere, merge, at: Date.now() };
    }

    // ---------- Render ----------
    function open(url) {
        if (!/^https:\/\/github\.com\//.test(url || "")) return;
        if (window.plugins && window.plugins.Linkprovider && typeof pluginLinkprovider_initialized !== "undefined" && pluginLinkprovider_initialized) window.plugins.Linkprovider.open(url);
        else window.open(url, "_blank", "noopener");
    }
    function tap(el, label, action) {
        el.setAttribute("role", "button"); el.tabIndex = 0; el.setAttribute("aria-label", label);
        el.addEventListener("click", action);
        el.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); action(); } });
    }

    /** One check or job: its icon in its colour. */
    const CHECK = { pass: ["check", "ok"], skip: ["dash", "dim"], fail: ["x", "bad"], run: ["spin", "run"], queue: ["clock", "dim"], approval: ["clock", "run"], cancel: ["dash", "dim"] };
    const stateIcon = s => { const [ic, role] = CHECK[s] || CHECK.queue; return `<span class="${role}">${icon(ic)}</span>`; };

    let view = null, filter = "", page = 0, pages = 1, timer = 0, every = 0;
    const FILTERS = { needs: p => C.NEEDS.includes(p.status), merge: p => p.status === "ready" };

    function chips(v) {
        const needs = v.prs.filter(FILTERS.needs).length + v.problems.length, merge = v.prs.filter(FILTERS.merge).length;
        const deploy = v.deploys.filter(d => d.status === "ready").length;
        const top = $("top");
        top.replaceChildren();
        const chip = (key, ic, role, n, label) => {
            const el = document.createElement("span");
            el.className = `chip${n ? "" : " zero"}`;
            el.setAttribute("aria-pressed", String(filter === key));
            el.innerHTML = `<span class="${n ? role : "dim"}">${icon(ic)}</span><b class="num">${n}</b><span class="lbl">${label}</span>`;
            tap(el, `${n} ${label}. ${filter === key ? "Show everything" : "Show only these"}`, () => { filter = filter === key ? "" : key; page = 0; render(); });
            top.append(el);
        };
        chip("needs", "alert", "bad", needs, "need you");
        chip("merge", "merge", "ok", merge, "can merge");
        if (v.deploys.length) chip("deploy", "box", "ok", deploy, "can deploy");
        if (v.elsewhere) {
            const el = document.createElement("span");
            el.className = "chip side-chip";
            el.innerHTML = `<span class="accent">${icon("eye")}</span><b class="num">${v.elsewhere}</b><span class="lbl">elsewhere</span>`;
            tap(el, `${v.elsewhere} reviews requested in other repositories`, () => open("https://github.com/pulls/review-requested"));
            top.append(el);
        }
        if (pages > 1) {
            const el = document.createElement("span");
            el.className = "chip pager";
            el.innerHTML = `<b class="num">${page + 1}</b><span class="of num">/${pages}</span>${icon("next")}`;
            tap(el, `Page ${page + 1} of ${pages}. Next page`, () => { page = (page + 1) % pages; render(); });
            top.append(el);
        }
        freshness(v);
    }
    /** Freshness only when it says something: data older than two polls, or GitHub out of reach. Updated in place
     * by the 3-second timer, so the chips under a finger are never rebuilt between polls. */
    function freshness(v) {
        const top = $("top");
        const late = stale || v.stale || "";
        let fresh = top.querySelector(".fresh");
        if (late || Date.now() - v.at > 2 * (every || 60000) + 30000) {
            if (!fresh) { fresh = document.createElement("span"); fresh.className = "fresh"; top.append(fresh); }
            const age = C.ago(v.at);
            fresh.textContent = late ? `${late} · ${age === "now" ? "just now" : `${age} ago`}` : `Updated ${age} ago`;
        } else if (fresh) fresh.remove();
        fit(top);
    }
    /** Too wide for the slot (wide letter-spacing in some Styles): the side chip's word goes first, then the side
     * chip, and only then the words of the three counts. Measured on the chips themselves: their invisible touch
     * margin may pass the edge. */
    function fit(top) {
        top.className = "top";
        const over = () => { const edge = top.getBoundingClientRect().right + 0.5; return [...top.children].some(c => c.getBoundingClientRect().right > edge); };
        for (const step of ["tight", "tighter", "tightest"]) if (over()) top.classList.add(step);
    }

    function prTile(p) {
        const [ic, role] = LOOK[p.status] || LOOK.passed;
        const el = document.createElement("article");
        el.className = `tile${p.changed ? " changed" : ""}`;
        el.dataset.status = p.status;
        const done = p.checks.filter(c => c.state === "pass" || c.state === "skip").length, total = p.checks.length;
        const side = total ? `<span class="pips">${p.checks.slice(0, 12).map(c => `<i class="${c.state}"></i>`).join("")}</span><span class="frac num">${done}<small>/${total}</small></span>`
            : `<span class="noci">${p.status === "unknown" ? "Unread" : p.hasCi ? (p.status === "queued" ? "Not started" : "No checks") : "No CI"}</span>`;
        const age = C.ago(p.createdAt);
        el.innerHTML = `<span class="badge ${role}">${icon(ic)}</span>`
            + `<span class="t clip">${p.isNew ? '<span class="new">New</span>' : ""}${esc(p.title)}</span>`
            + `<span class="side">${side}</span>`
            + `<span class="m clip"><span class="${role === "muted" || role === "dim" ? "" : role}">${esc(p.why)}</span> · ${esc(C.short(p.repo))} #${p.number}${age ? ` · ${age}` : ""}</span>`
            + (total ? `<span class="checks">${p.checks.slice(0, 10).map(c => `<span>${stateIcon(c.state)}<span class="clip">${esc(c.name)}</span></span>`).join("")}</span>` : "");
        tap(el, `${p.title}. ${p.why}. ${C.short(p.repo)} pull request ${p.number}. Opens on GitHub.`, () => {
            if (p.isNew) { memory.opened[p.repo] = [...(memory.opened[p.repo] || []), p.number]; save(); }
            open(p.url);
        });
        return el;
    }
    function problemTile(x) {
        const el = document.createElement("article");
        el.className = "tile";
        el.dataset.status = "error";
        el.innerHTML = `<span class="badge bad">${icon("alert")}</span><span class="t clip">${esc(x.title)}</span><span class="m clip">${esc(x.sub)}</span>`;
        if (x.url) tap(el, `${x.title}. ${x.sub}. Opens on GitHub.`, () => open(x.url));
        else el.setAttribute("aria-label", `${x.title}. ${x.sub}.`);
        return el;
    }
    function deployTile(d) {
        const [ic, role] = DLOOK[d.status] || DLOOK.none;
        const el = document.createElement("article");
        el.className = "tile";
        el.dataset.status = d.status;
        el.innerHTML = `<span class="badge ${role}">${icon(ic)}</span><span class="t clip">${esc(C.short(d.repo))} <span class="branch">${esc(d.watch.branch)}</span></span>`
            + (d.total ? `<span class="side"><span class="frac num">${d.done}<small>/${d.total}</small></span></span>` : "")
            + `<span class="m clip"><span class="${role === "muted" || role === "dim" ? "" : role}">${esc(d.why)}</span>${d.run ? ` · <span class="sha">${esc(d.run.sha)}</span> · ${C.ago(d.run.at)}` : ""}</span>`;
        tap(el, `${C.short(d.repo)} ${d.watch.branch}: ${HEADLINE[d.status] || ""}. ${d.why}. Opens on GitHub.`, () => open(d.run ? d.run.url : `https://github.com/${d.repo}/actions`));
        return el;
    }
    /** As many tiles as the area holds; past that, a pager on top turns the pages. */
    function tiles(v) {
        const box = $("tiles");
        let items;
        if (filter === "deploy") items = v.deploys.map(d => () => deployTile(d));
        else {
            const prs = filter ? v.prs.filter(FILTERS[filter]) : v.prs;
            items = [...(filter === "merge" ? [] : v.problems.map(x => () => problemTile(x))), ...prs.map(p => () => prTile(p))];
        }
        box.replaceChildren();
        const cs = getComputedStyle(box), cols = Math.max(1, Number(cs.getPropertyValue("--cols")) || 1);
        const min = parseFloat(cs.getPropertyValue("--tile-min")) || parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tile-min")) || 72;
        const gap = parseFloat(cs.rowGap) || 8;
        const rows = Math.max(1, Math.floor((box.clientHeight + gap) / (min + gap)));
        box.style.setProperty("--rows", rows);
        const room = rows * cols;
        if (!items.length) {
            const el = document.createElement("div");
            el.className = "empty";
            const [title, sub] = filter === "needs" ? ["Nothing needs you", "No failed checks, reviews or blocked merges."]
                : filter === "merge" ? ["Nothing to merge yet", v.merge ? "No open pull request is ready." : "Add a token for this owner to see merge readiness."]
                    : filter === "deploy" ? ["No builds", "Add a Deploy watch in the settings."] : ["No open pull requests", "All quiet in your repositories."];
            el.innerHTML = `<b>${title}</b><span>${sub}</span>`;
            box.append(el);
            pages = 1; page = 0;
            return;
        }
        pages = Math.max(1, Math.ceil(items.length / room));
        if (page >= pages) page = 0;
        items.slice(page * room, page * room + room).forEach(f => box.append(f()));
    }

    function deployCard(d, line) {
        const [ic, role] = DLOOK[d.status] || DLOOK.none;
        const el = document.createElement("article");
        el.className = `dcard${line ? " line" : ""}`;
        el.dataset.status = d.status;
        const name = esc(C.short(d.repo)), url = d.run ? d.run.url : `https://github.com/${d.repo}/actions`;
        tap(el, `${C.short(d.repo)} ${d.watch.branch}: ${HEADLINE[d.status] || ""}. ${d.why}. Opens on GitHub.`, () => open(url));
        if (line) {
            el.innerHTML = `<span class="${role}">${icon(ic)}</span><span class="clip"><b>${name}</b> ${esc(d.status === "building" && d.total ? `${HEADLINE.building} ${d.done}/${d.total}` : HEADLINE[d.status] || d.why)}</span>`;
            return el;
        }
        const f = d.failure;
        const headline = d.status === "building" ? (d.watch.job ? "Building image" : "Running")
            : f ? (f.rateLimited ? "Rate limited" : f.status === 401 ? "Token refused" : f.status === 403 ? "Access denied" : f.status === 404 ? "Not found" : f.status ? `GitHub ${f.status}` : "No connection") : HEADLINE[d.status] || d.status;
        const progress = (d.status === "building" || d.status === "pending") && d.total;
        el.innerHTML = `<div class="dh"><span class="badge ${role}">${icon(ic)}</span><span class="clip"><b>${name}</b> <span class="branch">${esc(d.watch.branch)}</span></span></div>`
            + `<div class="big clip ${d.status === "ready" ? "ok" : d.status === "failed" || d.status === "error" ? "bad" : ""}">${esc(headline)}</div>`
            + (progress ? `<div class="x-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${d.total}" aria-valuenow="${d.done}"><i></i></div>` : "")
            + `<div class="m">${progress ? `<span class="num">${d.done}/${d.total}</span> jobs · ` : ""}${d.status === "ready" ? "" : `${esc(d.why)}${d.run ? " · " : ""}`}${d.run ? `<span class="sha">${esc(d.run.sha)}</span> · ${C.ago(d.run.at)}` : ""}</div>`
            + (d.jobs && d.jobs.length ? `<div class="jobs">${d.jobs.slice(0, 8).map(j => `<span>${stateIcon(j.state)}<span class="clip">${esc(j.name)}</span></span>`).join("")}</div>` : "");
        const bar = el.querySelector(".x-bar > i");
        if (bar) bar.style.setProperty("--p", `${Math.round((d.done / d.total) * 100)}%`);
        return el;
    }
    /** Full cards while they fit; then one line each; then a line that opens the rest as tiles. */
    function deploys(v) {
        const box = $("deploys");
        const dr = d => (d.status in C.DEPLOY_RANK ? C.DEPLOY_RANK[d.status] : 9);
        v.deploys.sort((a, b) => dr(a) - dr(b));
        box.hidden = !v.deploys.length;
        $("widget").classList.toggle("solo", !v.deploys.length);
        box.replaceChildren();
        if (!v.deploys.length) return;
        const across = getComputedStyle(box).gridAutoFlow.startsWith("column");
        if (across) {
            const fits = Math.max(1, Math.floor((box.clientWidth + 8) / 248));
            const shown = v.deploys.length > fits ? fits - 1 : fits;
            v.deploys.slice(0, shown).forEach(d => box.append(deployCard(d)));
            if (v.deploys.length > shown) box.append(moreDeploys(v.deploys.length - shown));
            return;
        }
        const cards = v.deploys.map((d, i) => { const el = deployCard(d, false); box.append(el); return { d, el, i }; });
        const over = () => box.scrollHeight > box.clientHeight + 1;
        for (let i = cards.length - 1; i > 0 && over(); i--) { const line = deployCard(cards[i].d, true); cards[i].el.replaceWith(line); cards[i].el = line; }
        let hidden = 0;
        while (over() && cards.length - hidden > 1) {
            hidden++;
            box.querySelectorAll(".dcard").forEach(el => { if (el.classList.contains("more")) el.remove(); });
            cards[cards.length - hidden].el.remove();
            box.append(moreDeploys(hidden));
            if (over() && cards.length - hidden > 1) continue;
        }
    }
    function moreDeploys(n) {
        const el = document.createElement("article");
        el.className = "dcard line more";
        el.innerHTML = `<span class="muted">${icon("box")}</span><span class="clip"><b>${n} more</b> builds</span>`;
        tap(el, `${n} more builds. Show all builds`, () => { filter = "deploy"; page = 0; render(); });
        return el;
    }

    let stale = "";   // "", "Offline" or "Rate limited"
    function render() {
        if (!view) return;
        deploys(view);
        tiles(view);
        chips(view);
        for (const p of view.prs) p.changed = false;   // the flash plays once, not on every redraw
    }
    function overlay(title, sub) {
        $("overlay").classList.toggle("visible", !!title);
        $("widget").classList.toggle("blank", !!title);
        if (title) { $("overlayTitle").textContent = title; $("overlaySub").textContent = sub; }
    }

    // ---------- Polling ----------
    let busy = false, pauseUntil = 0;
    async function update() {
        if (/[?&]demo\b/.test(location.search)) {
            if (!view) filter = new URLSearchParams(location.search).get("filter") || "";
            view = window.CiPulseDemo ? window.CiPulseDemo(C) : null;
            overlay(""); return render();
        }
        const cfg = settings();
        if (!cfg.repos.length && !cfg.watches.length) {
            overlay("Add your repositories", cfg.errors.length ? cfg.errors[0] : "In the widget settings: owner/repo, up to eight, separated by commas.");
            return;
        }
        if (busy || Date.now() < pauseUntil) return;
        busy = true;
        try {
            const [results, deployList, elsewhere] = await Promise.all([
                G.pullRequests(cfg.repos, cfg.tokens, cfg.user),
                Promise.all(cfg.watches.map(w => G.watch(w, cfg.tokens))),
                G.elsewhere(cfg.user, cfg.repos, cfg.tokens).catch(() => (view ? view.elsewhere : 0))
            ]);
            forget(cfg.repos.map(r => r.full));
            const failures = results.filter(r => r.failure).map(r => r.failure);
            // Offline only when no request got an answer at all (no status): a refusal from GitHub is shown as such.
            const down = failures.length > 0 && failures.length === results.length && !failures.some(e => e.graph || (e.status && !e.rateLimited));
            stale = !down ? "" : failures.some(e => e && e.rateLimited) ? "Rate limited" : "Offline";
            const limited = failures.find(e => e && e.rateLimited);
            if (limited && failures.length === results.length) pauseUntil = limited.retryAt || Date.now() + 15 * 60000;
            view = model(cfg, results, deployList, elsewhere);
            save();
            const at = new Date(pauseUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            if (stale === "Rate limited" && !good.size) overlay("GitHub rate limit reached", `Back at ${at}. A read-only token raises the limit.`);
            // iCUE blocks every request of a widget until its network permission is approved, which looks just
            // like being offline from inside the page: say both.
            else if (stale && !good.size) overlay("No connection to GitHub", "If iCUE asked whether CI Pulse may use api.github.com, allow it. Otherwise check the network; trying again shortly.");
            else overlay("");
            render();
        } catch (e) {
            // Never a blank screen: an answer this version cannot read is said, and the next poll tries again.
            if (window.console) console.error("CI Pulse", e);
            overlay("CI Pulse could not read GitHub's answer", `${e && e.message ? e.message : e}. Trying again at the next update.`);
        } finally { busy = false; }
    }

    let key = null;
    window.CiPulse = { settings, model };
    window.icueEvents = {
        onICUEInitialized: update,
        onDataUpdated: () => {
            const k = ["ciRepos", "ciDeploy", "ciToken", "ciUser"].map(setting).join("\n");
            if (k !== key) { const first = key === null; key = k; if (!first) { G.clear(); good.clear(); pauseUntil = 0; filter = ""; page = 0; update(); } }
        }
    };
    window.icueEvents.onDataUpdated();
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => render()).observe($("widget"));
    // A webfont that arrives late changes widths: measure the summary and the pages again.
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(render);
    WidgetRuntime.onResume(update);
    update();
    const schedule = () => {
        const t = settings().tokens, ms = t.fallback || Object.keys(t.byOwner).length ? 60000 : 5 * 60000;
        if (ms !== every) { if (timer) clearInterval(timer); every = ms; timer = setInterval(update, ms); }
    };
    schedule();
    setInterval(() => { window.icueEvents.onDataUpdated(); schedule(); if (view) freshness(view); }, 3000);
})();
