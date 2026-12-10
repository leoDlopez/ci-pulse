(() => {
    "use strict";
    // CI Pulse's reads from GitHub. With a token, one GraphQL query per token covers every repository it opens:
    // pull requests, their checks, and GitHub's own merge state (required checks, reviews, conflicts, branch rules).
    // Without one (public repositories), the REST API gives pull requests and check runs but no merge state, so
    // nothing is called ready to merge. Post-merge workflows come from the REST Actions API either way.
    // REST answers carry an ETag; an unchanged answer is a 304, which GitHub does not count against the limit.
    const API = "https://api.github.com";
    const C = window.CiPulseCore;
    const MAX_PRS = 15;

    const etags = new Map();
    async function rest(path, token) {
        const url = API + path, key = (token ? token.slice(-6) : "-") + url, hit = etags.get(key);
        const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
        if (token) headers.Authorization = `Bearer ${token}`;
        if (hit) headers["If-None-Match"] = hit.etag;
        try {
            const r = await WidgetRuntime.requestJson(url, { headers, credentials: "omit" });
            const etag = r.headers && r.headers.get("etag");
            etags.delete(key);
            if (etag) { etags.set(key, { etag, data: r.data }); if (etags.size > 200) etags.delete(etags.keys().next().value); }
            return r.data;
        } catch (e) {
            if (e && e.status === 304 && hit) return hit.data;
            throw e;
        }
    }
    async function graphql(query, variables, token) {
        const r = await WidgetRuntime.requestJson(`${API}/graphql`, {
            method: "POST", credentials: "omit", body: JSON.stringify({ query, variables }),
            // mergeStateStatus still sits behind GitHub's merge-info preview.
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/vnd.github.merge-info-preview+json" }
        });
        return r.data || {};
    }
    const clear = () => etags.clear();

    // ---------- Pull requests ----------
    const PR_FIELDS = `nameWithOwner url
      workflows: object(expression: "HEAD:.github/workflows") { ... on Tree { entries { name } } }
      defaultBranchRef { target { ... on Commit { statusCheckRollup { state } } } }
      pullRequests(states: OPEN, first: ${MAX_PRS}, orderBy: { field: CREATED_AT, direction: DESC }) { totalCount nodes {
        number title url isDraft createdAt headRefOid author { login } mergeStateStatus reviewDecision
        reviewRequests(first: 10) { nodes { requestedReviewer { ... on User { login } } } }
        commits(last: 1) { nodes { commit {
          checkSuites(first: 20) { nodes { conclusion } }
          statusCheckRollup { contexts(first: 60) { nodes { __typename
            ... on CheckRun { name status conclusion detailsUrl startedAt completedAt }
            ... on StatusContext { context state targetUrl createdAt } } } } } } } } }`;

    // GitHub answers what a token may read and puts null where it may not (a check run of an app the token
    // cannot see, say), with the reason in the answer's errors. Lists are read without those nulls.
    const items = conn => (conn && Array.isArray(conn.nodes) ? conn.nodes.filter(Boolean) : []);
    const hidden = conn => !!(conn && Array.isArray(conn.nodes) && conn.nodes.some(n => !n));

    function prFromGraph(repo, p, me, hasCi) {
        const last = items(p.commits)[0];
        const commit = last && last.commit || {};
        const rollup = commit.statusCheckRollup && commit.statusCheckRollup.contexts;
        const nodes = items(rollup);
        const checks = C.latestChecks(nodes.map(n => n.__typename === "StatusContext"
            ? { name: n.context, state: C.statusState(n.state), url: n.targetUrl, started: n.createdAt, at: n.createdAt }
            : { name: n.name, state: C.checkState(n.status, n.conclusion), url: n.detailsUrl, started: n.startedAt, at: n.completedAt || n.startedAt }));
        const suites = items(commit.checkSuites);
        const asked = items(p.reviewRequests).some(r => r.requestedReviewer && me && String(r.requestedReviewer.login).toLowerCase() === me.toLowerCase());
        return {
            repo, number: p.number, title: String(p.title || ""), url: p.url, author: p.author ? p.author.login : "ghost", createdAt: p.createdAt,
            draft: !!p.isDraft, checks, approvalSuite: suites.some(s => s && s.conclusion === "ACTION_REQUIRED"), hasCi,
            merge: p.mergeStateStatus || "", review: p.reviewDecision || "", reviewRequested: asked, sha: p.headRefOid || "",
            // Check runs the token could not read. A fine-grained token cannot be given the Checks permission at all
            // (GitHub keeps it for GitHub Apps), so this is the usual case with one: fromActions() fills them in.
            hiddenChecks: hidden(rollup) || hidden(commit.checkSuites), hiddenRuns: hidden(rollup)
        };
    }

    // ---------- Checks through GitHub Actions ----------
    // Without the Checks permission, the checks GitHub Actions runs can still be read as the jobs of the workflow
    // runs of the pull request's head commit, with the Actions permission a fine-grained token can have.
    // One request per repository lists the recent runs (an ETag makes an unchanged list free); jobs are asked
    // only for runs not seen finished, since a finished run's jobs never change.
    const doneJobs = new Map();
    async function fromActions(result, token) {
        const want = result.prs.filter(p => p.hiddenChecks && p.sha);
        if (!want.length) return;
        let runs;
        try { runs = (await rest(`/repos/${result.repo}/actions/runs?per_page=100`, token)).workflow_runs || []; }
        catch (e) {
            for (const p of want) if (!p.checks.length) p.unknown = true;
            result.partial = [...(result.partial || []), e && (e.status === 403 || e.status === 404)
                ? "Check runs need the token's Actions access (read-only)" : "Could not read the GitHub Actions runs"];
            return;
        }
        // An older pull request's runs may be past the newest hundred: those commits are asked for one by one.
        const listed = new Set(runs.map(r => r && r.head_sha));
        const older = [...new Set(want.map(p => p.sha).filter(s => !listed.has(s)))];
        const more = await Promise.all(older.map(s => rest(`/repos/${result.repo}/actions/runs?head_sha=${s}&per_page=30`, token)
            .then(d => d.workflow_runs || [], () => [])));
        runs = runs.concat(...more);
        const shas = new Set(want.map(p => p.sha));
        const latest = new Map();   // the newest run of each workflow for each commit
        for (const r of runs) if (r && shas.has(r.head_sha)) { const k = `${r.head_sha}:${r.workflow_id}`; if (!latest.has(k)) latest.set(k, r); }
        const jobsOf = async r => {
            const key = `${result.repo}:${r.id}:${r.run_attempt || 1}`;
            if (doneJobs.has(key)) return doneJobs.get(key);
            const jobs = ((await rest(`/repos/${result.repo}/actions/runs/${r.id}/jobs?per_page=100`, token)).jobs || []);
            if (r.status === "completed") { doneJobs.set(key, jobs); if (doneJobs.size > 300) doneJobs.delete(doneJobs.keys().next().value); }
            return jobs;
        };
        const lists = await Promise.all([...latest.values()].map(r => jobsOf(r).then(jobs => ({ r, jobs }), () => ({ r, jobs: null }))));
        for (const p of want) {
            const mine = lists.filter(x => x.r.head_sha === p.sha);
            const found = [];
            for (const { r, jobs } of mine) {
                if (String(r.conclusion) === "action_required" || String(r.status) === "waiting") p.approvalSuite = true;
                // A run with no jobs yet (queued, or waiting for approval) still counts as one pending check.
                if (!jobs || !jobs.length) { found.push({ name: r.name, state: C.checkState(r.status, r.conclusion), url: r.html_url, started: r.run_started_at, at: r.updated_at }); continue; }
                for (const j of jobs) found.push({ name: j.name, state: C.checkState(j.status, j.conclusion), url: j.html_url, started: j.started_at, at: j.completed_at || j.started_at });
            }
            p.checks = C.latestChecks([...p.checks, ...found]);
            // A check run hidden from the token and not from GitHub Actions (another app's): say it cannot be read.
            if (!p.checks.length && p.hiddenRuns) p.unknown = true;
        }
    }

    /** Every repository one token opens, in one query. */
    async function viaGraph(list, token, me) {
        const vars = {}, parts = list.map((r, i) => { vars[`o${i}`] = r.owner; vars[`n${i}`] = r.name; return `r${i}: repository(owner: $o${i}, name: $n${i}) { ${PR_FIELDS} }`; });
        const query = `query(${list.map((_, i) => `$o${i}: String!, $n${i}: String!`).join(", ")}) { ${parts.join("\n")} }`;
        let answer;
        try { answer = await graphql(query, vars, token); } catch (e) { return list.map(r => ({ repo: r.full, failure: e })); }
        const errors = Array.isArray(answer.errors) ? answer.errors : [];
        return Promise.all(list.map((r, i) => {
            const node = answer.data && answer.data[`r${i}`];
            if (!node) {
                const e = errors.find(x => Array.isArray(x.path) && x.path[0] === `r${i}`) || errors[0] || {};
                return { repo: r.full, failure: { graph: e.type || "NOT_FOUND", rateLimited: e.type === "RATE_LIMITED" } };
            }
            const workflows = node.workflows && Array.isArray(node.workflows.entries) ? node.workflows.entries.length : 0;
            const nodes = items(node.pullRequests);
            const hasCi = workflows > 0 || !!(node.defaultBranchRef && node.defaultBranchRef.target && node.defaultBranchRef.target.statusCheckRollup)
                || nodes.some(p => { const c = items(p.commits)[0]; return !!(c && c.commit && c.commit.statusCheckRollup); });
            // What this token could not read in this repository, in GitHub's words. Reading the workflow folder
            // needs Contents, which is optional: without it "No CI" is judged from the checks alone.
            const partial = [...new Set(errors.filter(x => Array.isArray(x.path) && x.path[0] === `r${i}` && !x.path.includes("workflows"))
                .map(x => String(x.message || x.type || "")).filter(Boolean))].slice(0, 2);
            const result = { repo: node.nameWithOwner || r.full, url: node.url, hasCi, total: node.pullRequests ? node.pullRequests.totalCount : nodes.length,
                prs: nodes.map(p => prFromGraph(node.nameWithOwner || r.full, p, me, hasCi)), merge: true, partial };
            // The hidden check runs are expected (no Checks permission for fine-grained tokens): not a problem to
            // report once Actions fills them in.
            result.partial = partial.filter(m => !/not accessible by personal access token/i.test(m));
            return fromActions(result, token).then(() => result);
        }));
    }

    /** One public repository without a token: no merge state. */
    async function viaRest(r, me) {
        const [pulls, workflows] = await Promise.all([
            rest(`/repos/${r.full}/pulls?state=open&sort=created&direction=desc&per_page=${MAX_PRS}`),
            rest(`/repos/${r.full}/actions/workflows?per_page=1`).catch(() => null)
        ]);
        const open = (Array.isArray(pulls) ? pulls : []).filter(p => p && Number.isInteger(p.number));
        const runs = await Promise.all(open.map(p => rest(`/repos/${r.full}/commits/${p.head.sha}/check-runs?per_page=60`).then(d => d.check_runs || []).catch(() => null)));
        const hasCi = !!(workflows && workflows.total_count) || runs.some(x => x && x.length);
        return { repo: r.full, url: `https://github.com/${r.full}`, hasCi, total: open.length, merge: false,
            prs: open.map((p, i) => ({
                repo: r.full, number: p.number, title: String(p.title || ""), url: p.html_url, author: p.user ? p.user.login : "ghost", createdAt: p.created_at,
                draft: !!p.draft, hasCi, merge: "", review: "", unknown: !runs[i],
                checks: C.latestChecks((runs[i] || []).map(c => ({ name: c.name, state: C.checkState(c.status, c.conclusion), url: c.html_url, started: c.started_at, at: c.completed_at || c.started_at }))),
                approvalSuite: (runs[i] || []).some(c => c.conclusion === "action_required"),
                reviewRequested: !!me && (p.requested_reviewers || []).some(u => String(u.login).toLowerCase() === me.toLowerCase())
            })) };
    }

    async function pullRequests(repos, tokens, me) {
        const groups = new Map(), open = [];
        for (const r of repos) {
            const t = tokens.for(r.owner);
            if (t) { if (!groups.has(t)) groups.set(t, []); groups.get(t).push(r); } else open.push(r);
        }
        const out = await Promise.all([
            ...[...groups].map(([t, list]) => viaGraph(list, t, me)),
            ...open.map(r => viaRest(r, me).then(x => [x], e => [{ repo: r.full, failure: e }]))
        ]);
        return out.flat();
    }

    /** Reviews requested of the user in repositories the widget does not follow. */
    async function elsewhere(me, repos, tokens) {
        if (!me) return 0;
        const followed = new Set(repos.map(r => r.full.toLowerCase()));
        const q = `is:pr is:open archived:false review-requested:${me}`;
        // A fine-grained token sees one owner: ask with each one and count each pull request once. One that
        // fails is left out; only when all fail does the caller keep its last count.
        const all = [...new Set([tokens.fallback, ...Object.values(tokens.byOwner)].filter(Boolean))];
        if (all.length) {
            const seen = new Set();
            const answers = await Promise.allSettled(all.map(t => graphql(`query($q: String!) { search(query: $q, type: ISSUE, first: 50) { nodes { ... on PullRequest { url repository { nameWithOwner } } } } }`, { q }, t)));
            if (answers.every(a => a.status === "rejected")) throw answers[0].reason;
            for (const a of answers) {
                const nodes = a.status === "fulfilled" && a.value.data && a.value.data.search ? a.value.data.search.nodes : [];
                for (const n of nodes) if (n && n.repository && !followed.has(n.repository.nameWithOwner.toLowerCase())) seen.add(n.url);
            }
            return seen.size;
        }
        const d = await rest(`/search/issues?q=${encodeURIComponent(q)}&per_page=50`);
        return (d.items || []).filter(i => !followed.has(String(i.repository_url).replace(`${API}/repos/`, "").toLowerCase())).length;
    }

    // ---------- Post-merge workflows ----------
    const sameWorkflow = (run, name) => String(run.name).toLowerCase() === name.toLowerCase() || String(run.path || "").toLowerCase().endsWith("/" + name.toLowerCase());
    async function watch(w, tokens) {
        const token = tokens.for(w.owner);
        const base = { watch: w, repo: w.repo };
        try {
            const d = await rest(`/repos/${w.repo}/actions/runs?branch=${encodeURIComponent(w.branch)}&per_page=30&exclude_pull_requests=true`, token);
            const run = (d.workflow_runs || []).find(r => sameWorkflow(r, w.workflow));
            if (!run) {
                const all = await rest(`/repos/${w.repo}/actions/workflows?per_page=100`, token);
                const known = (all.workflows || []).some(x => sameWorkflow(x, w.workflow));
                return { ...base, status: known ? "none" : "error", why: known ? `No runs on ${w.branch} yet` : `No workflow named “${w.workflow}”` };
            }
            const jobs = await rest(`/repos/${w.repo}/actions/runs/${run.id}/jobs?per_page=50`, token);
            const state = C.deployState(w, run, jobs.jobs || []);
            return { ...base, ...state, run: { url: run.html_url, sha: String(run.head_sha || "").slice(0, 7), number: run.run_number, title: run.display_title || "", at: run.updated_at || run.created_at } };
        } catch (e) {
            return { ...base, status: "error", failure: e, why: e && e.status === 401 ? `GitHub refused the token for ${w.owner}`
                : e && e.status === 404 ? `Cannot read Actions of ${w.repo}: check the name and the token's Actions access`
                    : e && e.rateLimited ? "Trying again shortly"
                        : e && e.status === 403 ? `GitHub denied access: the ${w.owner} organization may block this token or not have approved it`
                            : e && e.status ? `GitHub answered ${e.status}; trying again shortly` : "No connection: check that iCUE lets CI Pulse use api.github.com" };
        }
    }

    window.CiPulseGitHub = { pullRequests, elsewhere, watch, clear };
})();
