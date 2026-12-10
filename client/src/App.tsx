import { useEffect, useState } from 'react';
import {
  api,
  type AuthMember,
  type BlockerCategory,
  type WorkspaceResponse,
} from './api.ts';
import './App.css';

type Tab = 'overview' | 'checkin' | 'blockers' | 'team';
type AuthMode = 'register' | 'join' | 'login';

const CATEGORY_LABELS: Record<BlockerCategory, string> = {
  none: 'No Blocker',
  code_review: 'Code Review',
  ci_cd: 'CI / CD Pipeline',
  api_dependency: 'External / Internal API',
  infrastructure: 'Infrastructure / DB',
  requirements: 'Spec / Requirements',
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function App() {
  const [token, setToken] = useState<string>(() => localStorage.getItem('cl_token') || '');
  const [member, setMember] = useState<AuthMember | null>(() => {
    const raw = localStorage.getItem('cl_member');
    return raw ? (JSON.parse(raw) as AuthMember) : null;
  });

  const [authMode, setAuthMode] = useState<AuthMode>('register');
  const [teamName, setTeamName] = useState('');
  const [teamIdInput, setTeamIdInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');

  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [workspace, setWorkspace] = useState<WorkspaceResponse | null>(null);

  const [yesterdayWork, setYesterdayWork] = useState('');
  const [todayPlan, setTodayPlan] = useState('');
  const [blockerText, setBlockerText] = useState('');
  const [blockerCategory, setBlockerCategory] = useState<BlockerCategory>('none');
  const [slackUrlInput, setSlackUrlInput] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);

  async function loadWorkspace(authToken: string, date: string) {
    try {
      const data = await api.getWorkspace(authToken, date);
      setWorkspace(data);
      setSlackUrlInput(data.team.slack_webhook_url || '');
      setYesterdayWork('');
      setTodayPlan('');
      setBlockerText('');
      setBlockerCategory('none');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load workspace';
      setError(msg);
      if (msg.toLowerCase().includes('token')) {
        localStorage.removeItem('cl_token');
        localStorage.removeItem('cl_member');
        setToken('');
        setMember(null);
      }
    }
  }

  useEffect(() => {
    if (!token) return;
    loadWorkspace(token, selectedDate);
  }, [token, selectedDate]);

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res =
        authMode === 'register'
          ? await api.register({
              teamName,
              name: nameInput,
              email: emailInput,
              password: passwordInput,
            })
          : authMode === 'join'
          ? await api.join({
              teamId: teamIdInput.trim(),
              name: nameInput,
              email: emailInput,
              password: passwordInput,
            })
          : await api.login({
              email: emailInput,
              password: passwordInput,
            });

      localStorage.setItem('cl_token', res.token);
      localStorage.setItem('cl_member', JSON.stringify(res.member));
      setToken(res.token);
      setMember(res.member);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError('');
    setBusy(true);
    try {
      await api.submitEntry(token, {
        entryDate: selectedDate,
        yesterdayWork,
        todayPlan,
        blockerText,
        blockerCategory: blockerText.trim() ? blockerCategory : 'none',
      });
      await loadWorkspace(token, selectedDate);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save standup');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateDigest() {
    if (!token) return;
    setError('');
    setBusy(true);
    try {
      await api.generateDigest(token, selectedDate);
      await loadWorkspace(token, selectedDate);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate digest');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSlack(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError('');
    setBusy(true);
    try {
      await api.updateSlackWebhook(token, slackUrlInput);
      await loadWorkspace(token, selectedDate);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save webhook');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleBlocker(entryId: string) {
    if (!token) return;
    setError('');
    try {
      await api.toggleBlockerResolved(token, entryId);
      await loadWorkspace(token, selectedDate);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update blocker');
    }
  }

  function copyTeamId() {
    if (!workspace) return;
    navigator.clipboard.writeText(workspace.team.id);
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 1800);
  }

  function logout() {
    localStorage.removeItem('cl_token');
    localStorage.removeItem('cl_member');
    setToken('');
    setMember(null);
    setWorkspace(null);
  }

  if (!token) {
    return (
      <main className="auth-shell">
        <section className="auth-panel">
          <div className="auth-header">
            <span className="brand-dot" />
            <span className="brand-name">CadenceLog</span>
          </div>
          <h1>
            {authMode === 'register' && 'Create team workspace'}
            {authMode === 'join' && 'Join existing team'}
            {authMode === 'login' && 'Sign in to workspace'}
          </h1>
          <p className="muted">
            Async daily check-ins, automated Slack digests, and recurring blocker analytics.
          </p>

          <div className="segmented">
            <button
              type="button"
              className={authMode === 'register' ? 'active' : ''}
              onClick={() => setAuthMode('register')}
            >
              Create Team
            </button>
            <button
              type="button"
              className={authMode === 'join' ? 'active' : ''}
              onClick={() => setAuthMode('join')}
            >
              Join Team
            </button>
            <button
              type="button"
              className={authMode === 'login' ? 'active' : ''}
              onClick={() => setAuthMode('login')}
            >
              Sign In
            </button>
          </div>

          <form onSubmit={handleAuth} className="form-stack">
            {authMode === 'register' && (
              <label className="field">
                <span>Engineering team name</span>
                <input
                  placeholder="Core Platform"
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  required
                />
              </label>
            )}
            {authMode === 'join' && (
              <label className="field">
                <span>Team workspace ID</span>
                <input
                  className="mono"
                  placeholder="Paste team UUID from teammate"
                  value={teamIdInput}
                  onChange={(e) => setTeamIdInput(e.target.value)}
                  required
                />
              </label>
            )}
            {authMode !== 'login' && (
              <label className="field">
                <span>Full name</span>
                <input
                  placeholder="Nancy Wangare"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  required
                />
              </label>
            )}
            <label className="field">
              <span>Work email</span>
              <input
                type="email"
                placeholder="engineer@company.dev"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>Password</span>
              <input
                type="password"
                placeholder="Min. 8 characters"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                required
              />
            </label>
            {error && <p className="error-text">{error}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy
                ? 'Authenticating...'
                : authMode === 'register'
                ? 'Create Workspace'
                : authMode === 'join'
                ? 'Join Team'
                : 'Continue'}
            </button>
          </form>
        </section>
      </main>
    );
  }

  if (!workspace) {
    return (
      <main className="auth-shell">
        <p className="muted mono">Loading workspace logs...</p>
      </main>
    );
  }

  const totalMembers = workspace.members.length;
  const checkinsToday = workspace.entries.length;
  const openBlockersCount = workspace.blockerFeed.filter((b) => !b.blocker_resolved).length;
  const topTrend = workspace.blockerTrends[0];
  const maxTrendCount = topTrend ? topTrend.totalCount : 1;

  return (
    <div className="console-layout">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-dot" />
          <span>CadenceLog</span>
        </div>

        <nav className="sidebar-nav">
          <button
            type="button"
            className={activeTab === 'overview' ? 'nav-item active' : 'nav-item'}
            onClick={() => setActiveTab('overview')}
          >
            Overview
          </button>
          <button
            type="button"
            className={activeTab === 'checkin' ? 'nav-item active' : 'nav-item'}
            onClick={() => setActiveTab('checkin')}
          >
            Daily Check-In
          </button>
          <button
            type="button"
            className={activeTab === 'blockers' ? 'nav-item active' : 'nav-item'}
            onClick={() => setActiveTab('blockers')}
          >
            Blocker Trends
          </button>
          <button
            type="button"
            className={activeTab === 'team' ? 'nav-item active' : 'nav-item'}
            onClick={() => setActiveTab('team')}
          >
            Team & Slack
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="invite-box">
            <span className="muted small">Team Invite ID</span>
            <div className="invite-row">
              <code className="small">{workspace.team.id.slice(0, 13)}...</code>
              <button type="button" className="copy-link" onClick={copyTeamId}>
                {copiedInvite ? 'Copied' : 'Copy UUID'}
              </button>
            </div>
          </div>
          {member && <span className="muted small">{member.name}</span>}
          <button type="button" className="btn-ghost full-width" onClick={logout}>
            Sign Out
          </button>
        </div>
      </aside>

      <div className="workspace">
        <header className="workspace-header">
          <div className="header-left">
            <h2>
              {activeTab === 'overview' && 'Standup Overview'}
              {activeTab === 'checkin' && 'Daily Check-In'}
              {activeTab === 'blockers' && 'Recurring Blocker Trends'}
              {activeTab === 'team' && 'Team Cadence & Slack Dispatch'}
            </h2>
            <span className="team-pill">{workspace.team.name}</span>
          </div>
          <div className="header-right">
            <span className="muted small">Log Date</span>
            <input
              type="date"
              className="date-picker"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
            />
          </div>
        </header>

        {error && (
          <div className="alert-bar">
            <span>{error}</span>
            <button type="button" className="btn-ghost" onClick={() => setError('')}>
              Dismiss
            </button>
          </div>
        )}

        <div className="workspace-body">
          <section className="metric-strip">
            <div className="metric-cell">
              <span className="metric-label">Daily Participation</span>
              <div className="metric-number">
                {checkinsToday} <span className="metric-denom">/ {totalMembers}</span>
              </div>
              <span className="metric-foot">Engineers checked in on {selectedDate}</span>
            </div>

            <div className="metric-cell">
              <span className="metric-label">Unresolved Blockers</span>
              <div className="metric-number">{openBlockersCount}</div>
              <span className="metric-foot">Active impediments across team</span>
            </div>

            <div className="metric-cell">
              <span className="metric-label">Top Recurring Bottleneck</span>
              <div className="metric-number">
                {topTrend ? CATEGORY_LABELS[topTrend.category] : 'None'}
              </div>
              <span className="metric-foot">
                {topTrend ? `${topTrend.totalCount} occurrences in 14d` : 'Clean 14-day window'}
              </span>
            </div>

            <div className="metric-cell">
              <span className="metric-label">Digest Status</span>
              <div className="metric-number">
                {workspace.digest ? 'Generated' : 'Pending'}
              </div>
              <span className="metric-foot">
                {workspace.digest?.slack_dispatched
                  ? 'Delivered to Slack channel'
                  : 'Ready for summary dispatch'}
              </span>
            </div>
          </section>

          {(activeTab === 'overview' || activeTab === 'checkin') && (
            <section className="panel-grid">
              <div className="panel">
                <div className="panel-head">
                  <div>
                    <h3>Submit Daily Standup</h3>
                    <p className="muted small">POST /api/standups/entries ({selectedDate})</p>
                  </div>
                </div>
                <form onSubmit={handleSubmitEntry} className="form-stack">
                  <label className="field">
                    <span>Yesterday — Completed work</span>
                    <textarea
                      placeholder="Merged PR #42 for JWT verification and database indexes"
                      value={yesterdayWork}
                      onChange={(e) => setYesterdayWork(e.target.value)}
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Today — Planned focus</span>
                    <textarea
                      placeholder="Implement blocker trend query and Slack webhook retry"
                      value={todayPlan}
                      onChange={(e) => setTodayPlan(e.target.value)}
                      required
                    />
                  </label>
                  <div className="panel-grid">
                    <label className="field">
                      <span>Blocker category</span>
                      <select
                        value={blockerCategory}
                        onChange={(e) => setBlockerCategory(e.target.value as BlockerCategory)}
                      >
                        <option value="none">None</option>
                        <option value="code_review">Code Review</option>
                        <option value="ci_cd">CI / CD Pipeline</option>
                        <option value="api_dependency">External / Internal API</option>
                        <option value="infrastructure">Infrastructure / DB</option>
                        <option value="requirements">Spec / Requirements</option>
                      </select>
                    </label>
                    <label className="field">
                      <span>Blocker details (optional)</span>
                      <input
                        placeholder="Leave blank if unblocked"
                        value={blockerText}
                        onChange={(e) => {
                          const val = e.target.value;
                          setBlockerText(val);
                          if (val.trim() && blockerCategory === 'none') {
                            setBlockerCategory('ci_cd');
                          }
                        }}
                      />
                    </label>
                  </div>
                  <button type="submit" className="btn-primary" disabled={busy}>
                    {busy ? 'Saving...' : 'Save Check-In'}
                  </button>
                </form>
              </div>

              <div className="panel">
                <div className="panel-head">
                  <div>
                    <h3>Daily Team Digest & Slack Dispatch</h3>
                    <p className="muted small">POST /api/standups/digest</p>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy || workspace.entries.length === 0}
                    onClick={handleGenerateDigest}
                  >
                    {workspace.digest ? 'Regenerate & Send' : 'Summarize & Send'}
                  </button>
                </div>

                {workspace.digest ? (
                  <div className="digest-box">
                    <p>{workspace.digest.summary_text}</p>
                    <div className="digest-meta">
                      <span>
                        Generated {new Date(workspace.digest.created_at).toLocaleTimeString()}
                      </span>
                      <span className={`tag ${workspace.digest.slack_dispatched ? 'ok' : 'warn'}`}>
                        {workspace.digest.slack_dispatched
                          ? 'Slack Dispatched'
                          : 'Stored Locally (No Webhook)'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="empty-state">
                    Record at least one team check-in, then generate the daily summary.
                  </div>
                )}

                <div className="panel-divider" />

                <div className="panel-head">
                  <h3>Check-In Feed ({workspace.entries.length})</h3>
                </div>

                {workspace.entries.length === 0 ? (
                  <div className="empty-state">No standups logged for {selectedDate}.</div>
                ) : (
                  <div className="entry-list">
                    {workspace.entries.map((entry) => (
                      <div key={entry.id} className="entry-card">
                        <div className="entry-card-top">
                          <strong>{entry.member_name}</strong>
                          {entry.blocker_category !== 'none' ? (
                            <span className={`tag ${entry.blocker_resolved ? 'ok' : 'danger'}`}>
                              {CATEGORY_LABELS[entry.blocker_category]}
                              {entry.blocker_resolved ? ' · Resolved' : ''}
                            </span>
                          ) : (
                            <span className="tag ok">Unblocked</span>
                          )}
                        </div>
                        <div className="entry-grid">
                          <span className="entry-key">Done</span>
                          <span>{entry.yesterday_work}</span>
                          <span className="entry-key">Next</span>
                          <span>{entry.today_plan}</span>
                          {entry.blocker_text && (
                            <>
                              <span className="entry-key">Blocker</span>
                              <span>{entry.blocker_text}</span>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {(activeTab === 'overview' || activeTab === 'blockers' || activeTab === 'team') && (
            <section className="panel-grid">
              {(activeTab === 'overview' || activeTab === 'blockers') && (
                <div className="panel">
                  <div className="panel-head">
                    <div>
                      <h3>14-Day Recurring Blocker Trends</h3>
                      <p className="muted small">Aggregated by impediment category</p>
                    </div>
                  </div>

                  {workspace.blockerTrends.length === 0 ? (
                    <div className="empty-state">No blockers reported in the last 14 days.</div>
                  ) : (
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Category</th>
                          <th>Frequency</th>
                          <th>Open</th>
                          <th>Latest Report</th>
                        </tr>
                      </thead>
                      <tbody>
                        {workspace.blockerTrends.map((trend) => {
                          const pct = Math.round((trend.totalCount / maxTrendCount) * 100);
                          return (
                            <tr key={trend.category}>
                              <td>
                                <strong>{CATEGORY_LABELS[trend.category]}</strong>
                                <div className="bar-track">
                                  <div className="bar-fill" style={{ width: `${pct}%` }} />
                                </div>
                              </td>
                              <td className="mono">{trend.totalCount}x</td>
                              <td className="mono">{trend.unresolvedCount}</td>
                              <td className="muted small">{trend.latestNote || '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}

                  {workspace.blockerFeed.length > 0 && (
                    <>
                      <div className="panel-divider" />
                      <div className="panel-head">
                        <h3>Blocker Resolution Log</h3>
                      </div>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Engineer</th>
                            <th>Impediment</th>
                            <th className="align-right">State</th>
                          </tr>
                        </thead>
                        <tbody>
                          {workspace.blockerFeed.map((item) => (
                            <tr key={item.id}>
                              <td>
                                <div>{item.member_name}</div>
                                <span className="muted small mono">{item.entry_date}</span>
                              </td>
                              <td>
                                <span className="small">{item.blocker_text}</span>
                              </td>
                              <td className="align-right">
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() => handleToggleBlocker(item.id)}
                                >
                                  {item.blocker_resolved ? 'Resolved' : 'Mark Resolved'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  )}
                </div>
              )}

              {(activeTab === 'overview' || activeTab === 'team') && (
                <div className="panel">
                  <div className="panel-head">
                    <div>
                      <h3>Weekly Member Progress (7 Days)</h3>
                      <p className="muted small">Check-in consistency & active blockers</p>
                    </div>
                  </div>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Member</th>
                        <th>7d Check-Ins</th>
                        <th>Open Blockers</th>
                        <th className="align-right">Last Active</th>
                      </tr>
                    </thead>
                    <tbody>
                      {workspace.weeklyProgress.map((row) => (
                        <tr key={row.memberId}>
                          <td>
                            <strong>{row.memberName}</strong>
                          </td>
                          <td className="mono">{row.checkinsCount} / 7</td>
                          <td className="mono">{row.openBlockers}</td>
                          <td className="align-right muted mono small">
                            {row.lastCheckin || 'Never'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className="panel-divider" />

                  <div className="panel-head">
                    <div>
                      <h3>Slack Incoming Webhook</h3>
                      <p className="muted small">PATCH /api/standups/slack</p>
                    </div>
                  </div>
                  <form onSubmit={handleSaveSlack} className="inline-row">
                    <input
                      type="url"
                      placeholder="https://hooks.slack.com/services/..."
                      value={slackUrlInput}
                      onChange={(e) => setSlackUrlInput(e.target.value)}
                    />
                    <button type="submit" className="btn-secondary" disabled={busy}>
                      Save Webhook
                    </button>
                  </form>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

export default App;