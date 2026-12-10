(() => {
    "use strict";
    // CI Pulse rules, free of the DOM and the network so they can be tested on their own: reading the three
    // settings, the state of a check, of a pull request and of a post-merge workflow, and the order of attention.

    const REPO = /^([A-Za-z0-9-]{1,39})\/([A-Za-z0-9_.-]{1,100})$/;
    const OWNER = /^[A-Za-z0-9-]{1,39}$/;
    const TOKEN = /^[A-Za-z0-9_]{20,255}$/;
    const MAX_REPOS = 8, MAX_WATCHES = 8;
    const split = text => String(text || "").split(/[,\n;]+/).map(s => s.trim()).filter(Boolean);
    const quote = s => `“${s.length > 40 ? s.slice(0, 39) + "…" : s}”`;

    /** "owner/repo, owner/repo": up to eight, without duplicates. */
    function parseRepos(text) {
        const repos = [], errors = [], seen = new Set();
        for (const item of split(text)) {
            const m = REPO.exec(item);
            if (!m) { errors.push(`Repositories: ${quote(item)} is not owner/repo.`); continue; }
            const key = item.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            if (repos.length === MAX_REPOS) { errors.push(`Repositories: only the first ${MAX_REPOS} are followed.`); break; }
            repos.push({ full: item, owner: m[1], name: m[2] });
        }
        return { repos, errors };
    }

    /** "owner=token, owner=token", or one bare token for every owner. A token is never echoed back in an error. */
    function parseTokens(text) {
        const byOwner = {}, errors = [];
        let fallback = "";
        for (const item of split(text).flatMap(s => s.split(/\s+/))) {
            const eq = item.indexOf("=");
            if (eq < 0) {
                if (TOKEN.test(item)) fallback = item;
                else errors.push("Tokens: one entry is not a GitHub token. Use owner=token.");
                continue;
            }
            const owner = item.slice(0, eq).trim(), token = item.slice(eq + 1).trim();
            if (!OWNER.test(owner)) errors.push(`Tokens: ${quote(owner)} is not an owner name.`);
            else if (!TOKEN.test(token)) errors.push(`Tokens: the token for ${owner} is not a GitHub token.`);
            else byOwner[owner.toLowerCase()] = token;
        }
        return { byOwner, fallback, errors, for: owner => byOwner[String(owner).toLowerCase()] || fallback || "" };
    }

    /** "owner/repo@branch: workflow > job", entries separated by commas. The job is the one that publishes the
     * image: without it a watch still shows its runs but never says ready to deploy. */
    function parseWatches(text) {
        const watches = [], errors = [];
        const items = String(text || "").split(/[,;\n]+(?=\s*[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+\s*@)/).map(s => s.trim()).filter(Boolean);
        for (const item of items) {
            const m = /^([^@\s]+)\s*@\s*([^:]+?)\s*:\s*(.*)$/.exec(item);
            if (!m || !REPO.test(m[1])) { errors.push(`Deploy watch: ${quote(item)} should read owner/repo@branch: workflow > job.`); continue; }
            const [workflow, job] = m[3].split(">").map(s => s.trim());
            if (!workflow) { errors.push(`Deploy watch: ${m[1]}@${m[2]} names no workflow.`); continue; }
            if (!/^[^\s~^:?*[\\]+$/.test(m[2])) { errors.push(`Deploy watch: ${quote(m[2])} is not a branch name.`); continue; }
            if (watches.length === MAX_WATCHES) { errors.push(`Deploy watch: only the first ${MAX_WATCHES} are followed.`); break; }
            const r = REPO.exec(m[1]);
            watches.push({ repo: m[1], owner: r[1], name: r[2], branch: m[2], workflow, job: job || "" });
        }
        return { watches, errors };
    }

    // ---------- Checks ----------
    const FAILED = ["failure", "timed_out", "startup_failure", "error"];
    /** One check, from REST (lower case) or GraphQL (upper case): pass, fail, run, queue, approval, skip, cancel. */
    function checkState(status, conclusion) {
        const s = String(status || "").toLowerCase(), c = String(conclusion || "").toLowerCase();
        if (s === "waiting" || c === "action_required") return "approval";
        if (s && s !== "completed") return s === "in_progress" ? "run" : "queue";
        if (c === "success" || c === "neutral") return "pass";
        if (FAILED.includes(c)) return "fail";
        if (c === "skipped") return "skip";
        if (c === "stale" || c === "cancelled") return "cancel";
        return s === "completed" ? "pass" : "queue";
    }
    /** A commit status (external CI): pending, success, failure, error. */
    const statusState = s => ({ success: "pass", failure: "fail", error: "fail", pending: "run", expected: "queue" })[String(s || "").toLowerCase()] || "queue";

    /** The latest check per name, in the order they started. */
    function latestChecks(list) {
        const by = new Map();
        for (const c of list || []) {
            if (!c || !c.name) continue;
            const prev = by.get(c.name);
            if (!prev || String(c.at || "") > String(prev.at || "")) by.set(c.name, c);
        }
        return [...by.values()].sort((a, b) => String(a.started || "~").localeCompare(String(b.started || "~")) || a.name.localeCompare(b.name));
    }

    // ---------- Pull requests ----------
    // Attention order, from the owner's list: failed, your review, ready to merge, new, running, waiting for
    // approval, blocked, then the quiet ones. A setting or access problem sits right under a failure; a pull request
    // whose checks could not be read this time (rate limit, network) waits with the blocked ones and asks nothing.
    const RANK = { failed: 0, error: 1, review: 2, ready: 3, running: 5, queued: 5, approval: 6, blocked: 7, unknown: 7, passed: 8, noci: 9, draft: 10 };
    const NEEDS = ["failed", "error", "review", "approval", "blocked"];

    /** What a pull request is waiting on, in one status and one short reason.
     *  pr: { checks: [{name, state}], approvalSuite, hasCi, draft, merge (GitHub mergeStateStatus or ""),
     *        review (REVIEW_REQUIRED | APPROVED | CHANGES_REQUESTED | ""), reviewRequested, createdAt, unknown } */
    function classify(pr, now = Date.now()) {
        const checks = pr.checks || [];
        const failed = checks.filter(c => c.state === "fail");
        const running = checks.find(c => c.state === "run");
        const queued = checks.some(c => c.state === "queue");
        const merge = String(pr.merge || "").toUpperCase(), review = String(pr.review || "").toUpperCase();
        if (pr.unknown) return { status: "unknown", why: "Checks unreadable right now" };
        // A draft is not asking for anything yet: it sits last whatever its checks say, with them as the reason.
        if (pr.draft || merge === "DRAFT") return { status: "draft", why: failed.length ? `Draft · ${failed[0].name} failed`
            : running || queued ? "Draft · checks running" : !checks.length && !pr.hasCi ? "Draft · no CI" : "Draft" };
        if (failed.length) return { status: "failed", why: `${failed[0].name} failed${failed.length > 1 ? ` (+${failed.length - 1})` : ""}` };
        if (pr.reviewRequested) return { status: "review", why: "Your review is requested" };
        if (pr.approvalSuite || checks.some(c => c.state === "approval")) return { status: "approval", why: "Workflows await approval" };
        if (running) return { status: "running", why: `${running.name} running` };
        if (queued) return { status: "queued", why: "Checks queued" };
        const noChecks = !checks.length;
        if (noChecks && pr.hasCi && now - Date.parse(pr.createdAt) < 10 * 60000) return { status: "queued", why: "Checks not started yet" };
        const lead = noChecks ? (pr.hasCi ? "No checks ran" : "No CI") : "Checks passed";
        if (merge === "CLEAN" || merge === "HAS_HOOKS") return { status: "ready", why: review === "APPROVED" ? `Approved · ${lead === "No CI" ? lead : lead[0].toLowerCase() + lead.slice(1)}` : lead };
        if (merge === "DIRTY") return { status: "blocked", why: "Merge conflicts" };
        if (merge === "BEHIND") return { status: "blocked", why: "Behind its base branch" };
        if (merge === "BLOCKED") return { status: "blocked", why: review === "CHANGES_REQUESTED" ? "Changes requested" : review === "REVIEW_REQUIRED" ? "Needs an approving review" : "Blocked by branch rules" };
        if (merge === "UNSTABLE") return { status: "ready", why: "Optional checks failed" };
        // GitHub is computing the merge state again (its base branch moved) and no earlier state is known.
        if (merge === "UNKNOWN") return { status: "passed", why: `${lead} · checking merge state` };
        // No merge state (no token, or GitHub still computing it): never claim ready.
        return noChecks && !pr.hasCi ? { status: "noci", why: "No CI" } : { status: "passed", why: `${lead} · merge state unknown` };
    }
    function rank(pr) {
        const base = pr.status in RANK ? RANK[pr.status] : 11;
        return pr.isNew && base > 4 ? 4 : base;
    }
    /** Attention first; inside one rank, what changed lately, then the newest. */
    function order(a, b) {
        return rank(a) - rank(b) || (b.changedAt || 0) - (a.changedAt || 0) || String(b.createdAt).localeCompare(String(a.createdAt));
    }

    // ---------- Post-merge workflows ----------
    /** The state of a watched workflow from its latest run and that run's jobs. */
    function deployState(watch, run, jobs) {
        if (!run) return { status: "none", why: `No runs of ${quote(watch.workflow)} on ${watch.branch} yet` };
        const list = (jobs || []).map(j => ({ name: j.name, state: checkState(j.status, j.conclusion), steps: j.steps || [] }));
        const done = list.filter(j => ["pass", "skip"].includes(j.state)).length;
        const job = watch.job ? list.find(j => j.name.toLowerCase() === watch.job.toLowerCase()) : null;
        const s = String(run.status || "").toLowerCase(), c = String(run.conclusion || "").toLowerCase();
        const base = { done, total: list.length, jobs: list };
        if (s === "waiting") return { ...base, status: "pending", why: "Waiting for approval" };
        if (s !== "completed" && s !== "in_progress") return { ...base, status: "pending", why: "Waiting to start" };
        if (s === "in_progress") {
            const now = list.find(j => j.state === "run");
            const step = now && now.steps.find(st => String(st.status).toLowerCase() === "in_progress");
            return { ...base, status: "building", why: now ? `${now.name}${step ? ` · ${step.name}` : ""}` : "Starting jobs" };
        }
        if (c === "success") {
            if (!watch.job) return { ...base, status: "passed", why: "Workflow passed · set the publishing job to know the image is out" };
            if (!job) return { ...base, status: "error", why: `No job ${quote(watch.job)} in this run` };
            if (job.state === "pass") return { ...base, status: "ready", why: "Image published" };
            return { ...base, status: "passed", why: `${job.name} ${job.state === "skip" ? "was skipped" : "did not run"}: no image` };
        }
        if (FAILED.includes(c)) {
            const bad = list.find(j => j.state === "fail");
            return { ...base, status: "failed", why: bad && job && bad === job ? "Publishing failed" : bad ? `${bad.name} failed` : "Workflow failed" };
        }
        return { ...base, status: "cancelled", why: "Cancelled" };
    }
    // Same order as pull requests: a failure, then an image ready to ship, then what is still building.
    const DEPLOY_RANK = { failed: 0, error: 1, ready: 2, building: 3, pending: 4, passed: 5, cancelled: 6, none: 7 };

    const short = full => String(full).split("/")[1] || String(full);
    const ago = (iso, now = Date.now()) => {
        const t = typeof iso === "number" ? iso : Date.parse(iso);
        if (!Number.isFinite(t)) return "";
        const m = Math.max(0, Math.round((now - t) / 60000));
        return m < 1 ? "now" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`;
    };

    window.CiPulseCore = { parseRepos, parseTokens, parseWatches, checkState, statusState, latestChecks, classify, rank, order, NEEDS,
        deployState, DEPLOY_RANK, short, ago, MAX_REPOS };
})();
