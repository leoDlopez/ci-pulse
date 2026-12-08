(() => {
    "use strict";

    // CI Pulse: for each repository, the checks of its default branch and every open pull request with its CI
    // stages (the check runs of its head commit). GitHub's REST API answers browsers directly (CORS).
    // Requests carry the last ETag: an unchanged answer is a 304, which GitHub does not count against the limit.
    // Without a token (60 requests an hour) the poll is every 5 minutes; with one, every minute.
    const $ = id => document.getElementById(id);
    const API = "https://api.github.com";
    const setting = (n, d) => (typeof window[n] !== "undefined" && window[n] !== null && window[n] !== "" ? String(window[n]) : d);
    const REPO = /^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/;
    const USER = /^[A-Za-z0-9-]{1,39}$/;
    const MAX_PRS = 8, DAY = 86400000;
    const FAILED = ["failure", "timed_out", "startup_failure"];

    function repos() {
        return [...new Set(setting("ciRepos", "").split(",").map(s => s.trim()).filter(s => REPO.test(s)))].slice(0, 4);
    }
    const user = () => { const u = setting("ciUser", "").trim(); return USER.test(u) ? u : ""; };
    function token() { const t = setting("ciToken", "").trim(); return /^[A-Za-z0-9_]{20,255}$/.test(t) ? t : ""; }

    /** State of one check run: pass, fail, run, wait (queued or not created yet), act (needs approval), skip, cancel. */
    function stageState(run) {
        if (!run) return "wait";
        if (run.status !== "completed") return run.status === "in_progress" ? "run" : "wait";
        const c = run.conclusion;
        if (c === "success" || c === "neutral") return "pass";
        if (FAILED.includes(c)) return "fail";
        if (c === "action_required") return "act";
        if (c === "skipped") return "skip";
        return "cancel";
    }
    /** One word for a whole set of stages; the order of the tests is the order of importance. */
    function summary(states) {
        if (!states.length) return "none";
        for (const s of ["fail", "act", "run"]) if (states.includes(s)) return s;
        if (states.includes("wait")) return "queue";
        return states.includes("cancel") ? "cancel" : "pass";
    }
    /** Check runs of a commit as stages: the latest run per name, in the order they started, then the stages this
     * repository's pull requests usually run that have not been created yet (a job waiting on another one). */
    function stages(runs, expected) {
        const byName = new Map();
        for (const r of Array.isArray(runs) ? runs : []) {
            if (!r || typeof r.name !== "string" || !r.name) continue;
            const prev = byName.get(r.name);
            if (!prev || (Number(r.id) || 0) > (Number(prev.id) || 0)) byName.set(r.name, r);
        }
        const time = r => { const t = Date.parse(r.started_at); return Number.isFinite(t) ? t : Infinity; };
        const list = [...byName.values()].sort((a, b) => (time(a) - time(b)) || a.name.localeCompare(b.name))
            .map(r => ({ name: r.name, state: stageState(r), url: r.html_url, at: r.completed_at || r.started_at || "" }));
        if (list.length) for (const name of expected || []) if (!byName.has(name)) list.push({ name, state: "wait", at: "" });
        return list;
    }
    /** Standings order: in trouble, then waiting for you, then on the road, then finished. */
    function rank(pr) {
        const s = summary(pr.stages.map(x => x.state));
        return s === "fail" ? 0 : pr.review ? 1 : s === "act" ? 2 : s === "run" || s === "queue" ? 3 : s === "none" ? 4 : 5;
    }
    const ago = at => {
        const t = Date.parse(at);
        if (!Number.isFinite(t)) return "";
        const m = Math.max(0, Math.round((Date.now() - t) / 60000));
        return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`;
    };

    // ---------- Memory: which pull requests were seen and opened, and the stages each repository runs ----------
    const store = WidgetRuntime.storage("ci-pulse");
    let memory = store.read();
    if (!memory || typeof memory !== "object") memory = {};
    for (const k of ["seen", "opened", "expected"]) if (!memory[k] || typeof memory[k] !== "object") memory[k] = {};
    const save = () => store.write(memory);

    /** Records the open pull requests of a repository and says which are new: appeared after the first look,
     * less than a day ago, and not opened from the widget since. The first look marks nothing as new. */
    function newness(repo, numbers) {
        const before = memory.seen[repo], now = Date.now(), seen = {};
        for (const n of numbers) seen[n] = before ? (before[n] !== undefined ? before[n] : now) : 0;
        memory.seen[repo] = seen;
        memory.opened[repo] = (Array.isArray(memory.opened[repo]) ? memory.opened[repo] : []).filter(n => numbers.includes(n));
        return n => seen[n] > 0 && now - seen[n] < DAY && !memory.opened[repo].includes(n);
    }

    // ---------- GitHub ----------
    const etags = new Map();
    async function get(path) {
        const url = API + path, hit = etags.get(url);
        const headers = { Accept: "application/vnd.github+json" };
        if (token()) headers.Authorization = `Bearer ${token()}`;
        if (hit) headers["If-None-Match"] = hit.etag;
        try {
            const r = await WidgetRuntime.requestJson(url, { headers, credentials: "omit" });
            const etag = r.headers && r.headers.get("etag");
            etags.delete(url);
            if (etag) { etags.set(url, { etag, data: r.data }); if (etags.size > 80) etags.delete(etags.keys().next().value); }
            return r.data;
        } catch (e) {
            if (e && e.status === 304 && hit) return hit.data;
            throw e;
        }
    }
    const checks = (repo, ref) => get(`/repos/${repo}/commits/${encodeURIComponent(ref)}/check-runs?per_page=50`)
        .then(d => (d && Array.isArray(d.check_runs) ? d.check_runs : []));

    async function loadRepo(repo, me) {
        const meta = await get(`/repos/${repo}`);
        const branch = meta && typeof meta.default_branch === "string" ? meta.default_branch : "main";
        const [pulls, mainRuns] = await Promise.all([
            get(`/repos/${repo}/pulls?state=open&sort=created&direction=desc&per_page=${MAX_PRS}`),
            checks(repo, branch).catch(() => null)
        ]);
        const open = (Array.isArray(pulls) ? pulls : []).filter(p => p && Number.isInteger(p.number));
        const runs = await Promise.all(open.map(p => (p.head && p.head.sha ? checks(repo, p.head.sha).catch(() => null) : Promise.resolve(null))));
        // The stages a pull request runs here: those of the one whose checks finished last.
        let last = 0;
        runs.forEach(list => {
            if (!list || !list.length || list.some(r => r.status !== "completed")) return;
            const end = Math.max(...list.map(r => Date.parse(r.completed_at) || 0));
            if (end > last) { last = end; memory.expected[repo] = stages(list).map(s => s.name).slice(0, 8); }
        });
        const isNew = newness(repo, open.map(p => p.number));
        const prs = open.map((p, i) => ({
            repo, number: p.number, title: String(p.title || ""), author: p.user && p.user.login ? p.user.login : "",
            draft: !!p.draft, created: p.created_at, url: p.html_url,
            stages: runs[i] ? stages(runs[i], memory.expected[repo]) : [],
            unknown: !runs[i],
            review: !!me && Array.isArray(p.requested_reviewers) && p.requested_reviewers.some(r => r && String(r.login).toLowerCase() === me.toLowerCase()),
            isNew: isNew(p.number)
        }));
        return { repo, branch, main: mainRuns ? stages(mainRuns) : null, prs, at: Date.now() };
    }
    const why = e => (e && e.status === 404 ? "not found: check the name or the token's access" : e && e.status === 401 ? "token refused"
        : e && e.rateLimited ? "rate limited" : "unreachable");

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
    /** A segment's label: the job name's first word ("Docker image" -> "Docker"), or the whole name when two jobs of
     * the commit share that word. The line under the title keeps the full name of the stage that fails or runs. */
    function short(name, all) {
        const first = n => String(n).split(/[\s/:(,]+/).filter(Boolean)[0] || String(n);
        const f = first(name);
        return all.filter(n => first(n) === f).length > 1 ? name : f;
    }
    const make = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text !== undefined) el.textContent = text; return el; };

    function mainStrip(m) {
        const el = make("div", "main");
        const name = m.repo.split("/")[1];
        if (m.error && !m.stale) {
            el.classList.add("fail");
            el.append(make("b", "", name), make("i", "mini"), make("i", "kite"), make("span", "", m.error), make("em", "", ""));
            tap(el, `${name}: ${m.error}`, () => open(`https://github.com/${m.repo}`));
            return el;
        }
        const list = m.main || [], s = summary(list.map(x => x.state));
        const mini = make("i", list.length > 8 ? "mini many" : "mini");
        for (const st of list.slice(0, 32)) mini.append(make("i", st.state));
        const failed = list.find(x => x.state === "fail"), running = list.find(x => x.state === "run");
        const done = list.filter(x => x.state === "pass" || x.state === "skip").length;
        const text = !m.main ? `${m.branch} · checks unavailable` : s === "none" ? `${m.branch} · no checks`
            : s === "fail" ? `${m.branch} · ${failed.name} failed` : s === "run" ? `${m.branch} · ${running.name} ${done}/${list.length}`
                : s === "queue" ? `${m.branch} · queued` : s === "act" ? `${m.branch} · waiting for approval`
                    : `${m.branch} · ${done}/${list.length} passed`;
        const latest = list.map(x => x.at).filter(Boolean).sort().pop();
        el.classList.add(s);
        if (m.stale) el.classList.add("stale");
        el.append(make("b", "", name), mini, make("i", "kite"), make("span", "", m.stale ? `${text} · offline` : text), make("em", "", latest ? ago(latest) : ""));
        tap(el, `${name} ${text}`, () => open(`https://github.com/${m.repo}/actions`));
        return el;
    }

    const shown = new Set();
    const onStage = new Map(), slides = [];   // the stage each rider was on, and the flags to move this render
    function row(pr, single) {
        const list = pr.stages, s = summary(list.map(x => x.state));
        const el = make("div", "r");
        el.classList.add(s);
        if (pr.review) el.classList.add("you");
        if (pr.draft) el.classList.add("draft");
        const key = `${pr.repo}#${pr.number}`;
        if (pr.isNew && !shown.has(key)) el.classList.add("arrive");
        shown.add(key);

        const who = make("div", "who"), title = make("b");
        if (pr.isNew) title.append(make("span", "tag new", "New"));
        if (pr.review) title.append(make("span", "tag you", "Your review"));
        title.append(document.createTextNode(pr.title));
        const failed = list.find(x => x.state === "fail"), running = list.find(x => x.state === "run");
        const done = list.filter(x => x.state === "pass" || x.state === "skip").length;
        const state = pr.unknown ? "checks unavailable" : s === "none" ? "no checks" : s === "fail" ? `${failed.name} failed`
            : s === "run" ? `${running.name} running` : s === "queue" ? "queued" : s === "act" ? "waiting for approval"
                : s === "cancel" ? "cancelled" : "checks passed";
        const counted = list.length > 4 && s !== "none" ? ` · ${done}/${list.length}` : "";
        const sub = [single ? "" : pr.repo.split("/")[1], pr.draft ? "draft" : "", state + counted, pr.author].filter(Boolean).join(" · ");
        who.append(title, make("small", "", sub));

        const st = make("div", "st");
        if (list.length > 4) st.classList.add("many");
        else st.dataset.lane = `${pr.repo}|${list.length}`;
        // Past 32 checks the segments would vanish: keep the ones that need attention, then the rest in order.
        const segs = list.length > 32 ? [...list.filter(x => x.state !== "pass" && x.state !== "skip"), ...list.filter(x => x.state === "pass" || x.state === "skip")].slice(0, 32) : list;
        for (const x of (segs.length ? segs : [{ name: pr.unknown ? "" : "no checks", state: "wait" }])) {
            const seg = make("div", `s ${x.state}`);
            if (x.state === "run") seg.append(make("i", "kite"));
            seg.append(make("span", "", short(x.name, segs.map(y => y.name))));
            seg.title = x.name;
            st.append(seg);
        }
        const at = segs.findIndex(x => x.state === "run");
        const was = onStage.get(key);
        if (at >= 0 && was !== undefined && was >= 0 && was !== at) slides.push({ st, from: was, to: at });
        onStage.set(key, at);
        el.append(make("div", "bib", String(pr.number)), who, st, make("div", "gap", pr.created ? `+${ago(pr.created)}` : ""));
        tap(el, `Pull request ${pr.number}, ${pr.title}, ${state}${pr.review ? ", your review is requested" : ""}`, () => {
            if (pr.isNew) { memory.opened[pr.repo] = [...(memory.opened[pr.repo] || []), pr.number]; save(); pr.isNew = false; }
            open(s === "fail" || s === "run" || s === "act" ? `${pr.url}/checks` : pr.url);
            render(last);
        });
        return el;
    }

    /** Rows of one repository with the same number of stages share column widths, sized by the longest label at each
     * stage, so a stage starts at the same x on every row and the sheet scans straight down. */
    function lanes() {
        const groups = new Map();
        for (const st of $("standings").querySelectorAll(".st[data-lane]")) {
            if (!groups.has(st.dataset.lane)) groups.set(st.dataset.lane, []);
            groups.get(st.dataset.lane).push(st);
        }
        for (const sts of groups.values()) {
            // weight: label length; floor: the widest label at that stage, its padding and a check icon, so only the
            // longest stage name may ellipsize (the subline carries it whole).
            const weight = [], floor = [];
            for (const st of sts) [...st.children].forEach((seg, i) => {
                const span = seg.querySelector("span"), css = getComputedStyle(seg), em = parseFloat(css.fontSize) || 18;
                const need = (span ? span.scrollWidth : 0) + (parseFloat(css.paddingLeft) || 0) + (parseFloat(css.paddingRight) || 0) + em * 0.62 + 4 + 1;
                weight[i] = Math.max(weight[i] || 0, seg.textContent.length + 2);
                floor[i] = Math.max(floor[i] || 0, Math.ceil(need));
            });
            const longest = weight.indexOf(Math.max(...weight));
            const cols = weight.map((w, i) => `minmax(${i === longest ? 0 : floor[i]}px, ${w}fr)`).join(" ");
            for (const st of sts) st.style.setProperty("--cols", cols);
        }
    }

    /** Shows the rows that fit whole; the rest are counted, never cut in half. */
    function fit() {
        const box = $("standings"), rows = [...box.querySelectorAll(".r")];
        if (!rows.length || !box.clientHeight) { $("more").textContent = ""; return; }
        rows.forEach(r => { r.hidden = false; });
        const step = rows[0].getBoundingClientRect().height || 1;
        const room = Math.max(1, Math.floor((box.clientHeight + 1) / step));
        rows.forEach((r, i) => { r.hidden = i >= room; });
        const hidden = rows.length - Math.min(room, rows.length);
        $("more").textContent = hidden ? `+${hidden} more pull request${hidden === 1 ? "" : "s"}` : "";
    }

    let last = null;
    function render(state) {
        if (!state) return;
        last = state;
        const { models, elsewhere } = state;
        $("mains").replaceChildren(...models.map(mainStrip));
        const away = $("elsewhere");
        away.hidden = !elsewhere;
        away.replaceChildren(make("b", "", String(elsewhere || 0)), document.createTextNode(elsewhere === 1 ? "review asked in another repository" : "reviews asked in other repositories"));
        const prs = models.flatMap(m => m.prs || []).sort((a, b) => rank(a) - rank(b) || Date.parse(b.created) - Date.parse(a.created));
        const single = models.length === 1;
        if (prs.length) $("standings").replaceChildren(...prs.map(pr => row(pr, single)));
        else {
            const p = make("p", "quiet");
            const ok = models.filter(m => !m.error || m.stale);
            p.append(document.createTextNode(ok.length ? "No open pull requests" : "No pull requests to show"));
            if (ok.length === 1) { p.append(document.createTextNode(" in ")); p.append(make("b", "", ok[0].repo.split("/")[1])); }
            p.append(document.createTextNode("."));
            $("standings").replaceChildren(p);
        }
        lanes();
        fit();
        // The flag of the last kilometre slides once from the stage that finished to the one now running.
        const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
        for (const { st, from, to } of slides.splice(0)) {
            const a = st.children[from], b = st.children[to], kite = b && b.querySelector(".kite");
            if (still || !a || !kite || !kite.animate) continue;
            const dx = a.getBoundingClientRect().left - b.getBoundingClientRect().left;
            kite.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], { duration: 900, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
        }
    }
    function overlay(title, sub) {
        $("overlay").classList.toggle("visible", !!title);
        if (title) { $("overlayTitle").textContent = title; $("overlaySub").textContent = sub; }
    }

    // ---------- Polling ----------
    const good = new Map();
    let busy = false, pauseUntil = 0;
    async function update() {
        if (/[?&]demo\b/.test(location.search)) return render(demo());
        const list = repos();
        if (!list.length) { overlay("No repository", "Add owner/repo in the widget settings: up to four, separated by commas."); return; }
        if (busy || Date.now() < pauseUntil) return;
        busy = true;
        try {
            const me = user();
            const results = await Promise.all(list.map(repo => loadRepo(repo, me).catch(e => ({ repo, failure: e }))));
            let elsewhere = 0;
            if (me) {
                try {
                    const d = await get(`/search/issues?q=${encodeURIComponent(`is:pr is:open archived:false review-requested:${me}`)}&per_page=50`);
                    const followed = new Set(list.map(r => r.toLowerCase()));
                    elsewhere = (d && Array.isArray(d.items) ? d.items : []).filter(i => !followed.has(String(i.repository_url || "").replace(`${API}/repos/`, "").toLowerCase())).length;
                } catch (_) { elsewhere = 0; }
            }
            const models = results.map(r => {
                if (!r.failure) { good.set(r.repo, r); return r; }
                const kept = good.get(r.repo);
                return kept ? { ...kept, stale: true, error: why(r.failure) } : { repo: r.repo, error: why(r.failure), prs: [] };
            });
            const failures = results.filter(r => r.failure).map(r => r.failure);
            if (failures.length === results.length) {
                const limited = failures.find(e => e && e.rateLimited);
                if (limited) {
                    pauseUntil = limited.retryAt || Date.now() + 15 * 60000;
                    const at = new Date(pauseUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
                    overlay("GitHub rate limit reached", `Back at ${at}${/\.$/.test(at) ? "" : "."}${token() ? "" : " A read-only token raises the limit."}`);
                } else if (failures.every(e => e && e.status === 401)) overlay("GitHub refused the token", "Check the token in the widget settings, or clear it for public repositories.");
                else if (!good.size) overlay("GitHub unreachable", "Trying again shortly.");
                else overlay("");
            } else overlay("");
            save();
            render({ models, elsewhere });
        } finally { busy = false; }
    }

    function demo() {
        const m = 60000, iso = d => new Date(Date.now() - d).toISOString();
        const run = (name, state, started) => ({ name, state, at: iso(started) });
        const wait = name => ({ name, state: "wait", at: "" });
        // Two repositories with two different pipelines: the widget draws whatever jobs a repository runs.
        const P = "pass", T = "Conventional Commit title", D = "Docker image";
        return {
            elsewhere: 2,
            models: [
                { repo: "demo/api-gateway", branch: "main", main: [run("lint", P, 30 * m), run("test", P, 26 * m), run("deploy", P, 12 * m)], prs: [
                    { repo: "demo/api-gateway", number: 137, title: "Refactor billing webhooks", author: "ana-r", created: iso(5 * 60 * m), url: "https://github.com/demo/api-gateway/pull/137",
                        stages: [run("lint", P, 40 * m), run("test", "fail", 38 * m), wait("build")] },
                    { repo: "demo/api-gateway", number: 142, title: "Rate limiter on the auth routes", author: "leo-l", created: iso(2 * 60 * m), url: "https://github.com/demo/api-gateway/pull/142", review: true,
                        stages: [run("lint", P, 6 * m), run("test", "run", 4 * m), wait("build")] },
                    { repo: "demo/api-gateway", number: 140, title: "Structured logs for the worker", author: "ana-r", created: iso(9 * 60 * m), url: "https://github.com/demo/api-gateway/pull/140", draft: true,
                        stages: [run("lint", P, 300 * m), run("test", P, 290 * m), run("build", P, 280 * m)] }] },
                { repo: "demo/web-app", branch: "main", main: [run("build", P, 9 * m), run(D, "run", 3 * m)], prs: [
                    { repo: "demo/web-app", number: 145, title: "Fix a typo in the README", author: "dependabot", created: iso(4 * m), url: "https://github.com/demo/web-app/pull/145", isNew: true,
                        stages: [wait("build"), wait(T), wait(D)] },
                    { repo: "demo/web-app", number: 139, title: "Bump Node to 22", author: "leo-l", created: iso(26 * 60 * m), url: "https://github.com/demo/web-app/pull/139",
                        stages: [run("build", P, 900 * m), run(T, P, 900 * m), run(D, P, 880 * m)] }] }
            ]
        };
    }

    let key = "";
    window.CiPulse = { stageState, summary, stages, rank, short };
    window.icueEvents = { onICUEInitialized: update, onDataUpdated: () => { const k = setting("ciRepos", "") + setting("ciUser", "") + token(); if (k !== key) { key = k; etags.clear(); pauseUntil = 0; update(); } } };
    tap($("elsewhere"), "Reviews requested in other repositories", () => open("https://github.com/pulls/review-requested"));
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => { lanes(); fit(); }).observe($("standings"));
    window.addEventListener("resize", fit);
    WidgetRuntime.onResume(update);
    update();
    let timer = 0, every = 0;
    const schedule = () => {
        const ms = token() ? 60000 : 5 * 60000;
        if (ms !== every) { if (timer) clearInterval(timer); every = ms; timer = setInterval(update, ms); }
    };
    schedule();
    setInterval(() => { window.icueEvents.onDataUpdated(); schedule(); }, 3000);
})();
