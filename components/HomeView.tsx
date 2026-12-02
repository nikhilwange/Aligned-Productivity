import React, { useMemo, useState } from 'react';
import { RecordingSession, TrackedActionItem, SubscriptionState } from '../types';
import { Skeleton, SessionCardSkeleton } from './Skeleton';
import EmptyState from './EmptyState';
import { formatDateShort, formatDateFull, formatDuration } from '../utils/formatters';
import { initialsOf, colorFor } from '../utils/avatar';
import { TIERS, minutesToHoursLabel } from '../config/tiers';
import { upgradeTiersFor } from '../hooks/usePaywall';

interface HomeViewProps {
  user: { name: string; email: string };
  recordings: RecordingSession[];
  actionItems?: TrackedActionItem[];
  isLoading?: boolean;
  onSelectSession: (id: string) => void;
  onStartNew: () => void;
  usage?: SubscriptionState;
  onUpgrade?: () => void;
}

// Aligned's remote MCP server (api/mcp.ts) — the same URL works for every client.
const MCP_SERVER_URL = 'https://getitaligned.com/api/mcp';
const CONNECTOR_NAME = 'Aligned';

type AssistantId = 'claude' | 'chatgpt' | 'grok';

// Claude can be deep-linked with the URL prefilled; ChatGPT and Grok have no
// such link, so those tabs show manual steps plus a copy-URL button.
const ASSISTANTS: Record<AssistantId, {
  label: string;
  blurb: string;
  steps?: string[];
  openLabel: string;
  openUrl: string;
  note: string;
}> = {
  claude: {
    label: 'Claude',
    blurb: 'Ask Claude about your meetings, action items, and decisions — right from Claude.ai or Claude Desktop.',
    openLabel: 'Add to Claude',
    openUrl:
      `https://claude.ai/customize/connectors?modal=add-custom-connector` +
      `&connectorName=${encodeURIComponent(CONNECTOR_NAME)}` +
      `&connectorUrl=${encodeURIComponent(MCP_SERVER_URL)}`,
    note: "Requires a Claude Pro, Max, Team, or Enterprise plan. You'll be asked to review and confirm on Claude's side.",
  },
  chatgpt: {
    label: 'ChatGPT',
    blurb: 'Use your Aligned meetings and action items inside ChatGPT conversations.',
    steps: [
      'In ChatGPT, open Settings → Apps → Advanced settings and turn on Developer mode.',
      'Click Create app, name it "Aligned" and paste the server URL below.',
      'Choose OAuth for authentication, then sign in with your Aligned account and approve.',
    ],
    openLabel: 'Open ChatGPT',
    openUrl: 'https://chatgpt.com/#settings/Connectors',
    note: 'Developer mode is available on ChatGPT Plus, Pro, Business, Enterprise, and Edu (web).',
  },
  grok: {
    label: 'Grok',
    blurb: 'Let Grok and Grok Bot read your meetings and manage action items.',
    steps: [
      'Grok Bot (desktop): open Connect apps → Add a custom connector, choose Remote HTTPS and paste the server URL below. Leave the Client ID blank.',
      'grok.com: open Connectors → New Connector → Custom and paste the same URL.',
      'Click Authorize, sign in with your Aligned account and approve. Then type @Aligned in a chat.',
    ],
    openLabel: 'Open Grok connectors',
    openUrl: 'https://grok.com/connectors',
    note: 'On Grok Business/Enterprise, a team admin may need to allow the server first.',
  },
};

const USAGE_BANNER_DISMISS_KEY = () => {
  const d = new Date();
  return `aligned-usage-banner-dismissed-${d.getFullYear()}-${d.getMonth() + 1}`;
};

const STORAGE_KEY = 'aligned-action-items-done';
const loadDoneIds = (): Set<string> => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch { return new Set(); }
};

const getGreeting = () => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
};

const HomeView: React.FC<HomeViewProps> = ({
  user, recordings, actionItems, isLoading, onSelectSession, onStartNew, usage, onUpgrade
}) => {
  const doneIds = useMemo(() => loadDoneIds(), []);

  // Usage banner (≥80% of the monthly audio budget), dismissible per month.
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(() => {
    try { return localStorage.getItem(USAGE_BANNER_DISMISS_KEY()) === '1'; } catch { return false; }
  });
  const dismissBanner = () => {
    setBannerDismissed(true);
    try { localStorage.setItem(USAGE_BANNER_DISMISS_KEY(), '1'); } catch { /* ignore */ }
  };
  const showUsageBanner =
    !!usage && !usage.loading && usage.tier !== 'max' && usage.capPercent >= 0.8 && !bannerDismissed;
  const usageLimitLabel = usage ? minutesToHoursLabel(TIERS[usage.tier].monthlyMinutes) : '';
  const usedHoursLabel = usage ? (usage.usage.minutes / 60).toFixed(1) : '0';
  // Next plan up: Free → Lite → Plus → Pro → Max.
  const nextTier = usage ? upgradeTiersFor(usage.tier)[0] : undefined;
  const nextTierLabel = nextTier ? TIERS[nextTier].label : 'Pro';

  const completedRecordings = useMemo(() =>
    recordings.filter(r => r.status === 'completed'),
    [recordings]
  );

  const pendingCount = useMemo(() => {
    if (actionItems) return actionItems.filter(i => i.status !== 'completed').length;
    let count = 0;
    completedRecordings.forEach(rec => {
      (rec.analysis?.actionPoints ?? []).forEach((_, i) => {
        if (!doneIds.has(`${rec.id}-${i}`)) count++;
      });
    });
    return count;
  }, [actionItems, completedRecordings, doneIds]);

  const thisMonthSessions = useMemo(() => {
    const now = new Date();
    return recordings.filter(r => {
      const d = new Date(r.date);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).length;
  }, [recordings]);

  const totalHours = useMemo(() =>
    completedRecordings.reduce((acc, r) => acc + r.duration, 0) / 3600,
    [completedRecordings]
  );

  const recentSessions = completedRecordings
    .slice()
    .sort((a, b) => b.date - a.date)
    .slice(0, 6);

  const todayLabel = formatDateFull(Date.now());
  const firstName = user.name.split(' ')[0];

  // Synthesize "next meeting" from the most recent session if data is sparse —
  // matches the Granola "Up next" CTA without requiring calendar integration.
  const nextSession = recentSessions[0];

  return (
    <div className="h-full overflow-y-auto bg-[var(--bg)] scrollbar-hide">

      {/* Top row: greeting on left, dark pill record button on right */}
      <div className="px-6 md:px-10 pt-10 pb-6 max-w-5xl mx-auto">
        <div className="flex items-end justify-between gap-6 flex-wrap mb-7">
          <div>
            <div className="text-[13px] text-[var(--text-tertiary)] mb-1.5">{todayLabel}</div>
            <h1 className="font-display-tight text-[34px] font-semibold leading-[1.05] mb-1 text-[var(--text-primary)]">
              {getGreeting()}, {firstName}.
            </h1>
            <p className="text-[15px] text-[var(--text-tertiary)]">
              {isLoading && recordings.length === 0
                ? 'Loading your sessions…'
                : pendingCount > 0
                  ? <>You have <b className="text-[var(--text-primary)] font-semibold">{pendingCount} pending action items</b>.</>
                  : 'All caught up. Ready for your next session.'}
            </p>
          </div>
          <button
            onClick={onStartNew}
            className="inline-flex items-center gap-2.5 px-5 py-3 rounded-full text-sm font-medium hover:opacity-90 active:scale-[0.98] transition"
            style={{ background: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
          >
            <span className="w-2 h-2 rounded-full" style={{ background: 'var(--accent-2)' }} />
            Start recording
          </button>
        </div>

        {/* Usage banner — shown at ≥80% of the monthly audio budget. */}
        {showUsageBanner && (
          <div className="mb-6 flex items-center gap-3 p-4 rounded-2xl bg-amber-500/[0.08] border border-amber-500/25">
            <svg className="w-5 h-5 text-amber-300 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <div className="flex-1 text-sm text-[var(--text-primary)]/90">
              You've used <b className="font-semibold">{usedHoursLabel} of your {usageLimitLabel}</b> of audio this month.{' '}
              <button onClick={onUpgrade} className="font-semibold text-amber-300 hover:text-amber-200 underline">
                Upgrade to {nextTierLabel} →
              </button>
            </div>
            <button
              onClick={dismissBanner}
              aria-label="Dismiss"
              className="p-1 -m-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        {/* Loading skeleton */}
        {isLoading && recordings.length === 0 ? (
          <>
            <div className="grid grid-cols-3 gap-3 mb-6">
              {[0, 1, 2].map(i => (
                <div key={i} className="bg-[var(--bg-elevated)] rounded-2xl p-6 border border-[var(--border)] space-y-3">
                  <Skeleton className="h-9 w-16" />
                  <Skeleton className="h-3 w-28" />
                </div>
              ))}
            </div>
            <div className="bg-[var(--bg-elevated)] rounded-[18px] p-6 mb-8 space-y-3 border border-[var(--border)]">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-5 w-56" />
              <Skeleton className="h-3 w-40" />
            </div>
            <div className="space-y-2">
              <SessionCardSkeleton />
              <SessionCardSkeleton />
            </div>
          </>
        ) : (
        <>

        {/* Stats grid — middle stat highlighted in olive-soft */}
        <div className="grid grid-cols-3 gap-3 mb-6">
          <div className="rounded-2xl px-6 py-5 bg-[var(--bg-sunken)]">
            <div className="font-display-tight text-[38px] font-semibold leading-none text-[var(--text-primary)] tabular-nums">
              {totalHours.toFixed(1)}<span className="text-[22px] text-[var(--text-tertiary)] ml-0.5">h</span>
            </div>
            <div className="mt-2.5 text-[13px] text-[var(--text-tertiary)]">Meetings logged</div>
          </div>
          <div
            className="rounded-2xl px-6 py-5"
            style={{ background: 'var(--accent-soft)' }}
          >
            <div
              className="font-display-tight text-[38px] font-semibold leading-none tabular-nums"
              style={{ color: 'var(--accent)' }}
            >
              {pendingCount}
            </div>
            <div className="mt-2.5 text-[13px] text-[var(--text-tertiary)]">Action items captured</div>
          </div>
          <div className="rounded-2xl px-6 py-5 bg-[var(--bg-sunken)]">
            <div className="font-display-tight text-[38px] font-semibold leading-none text-[var(--text-primary)] tabular-nums">
              {thisMonthSessions}
            </div>
            <div className="mt-2.5 text-[13px] text-[var(--text-tertiary)]">Sessions this month</div>
          </div>
        </div>

        {/* Up next CTA — high-contrast inverse card.
           In granola: dark ink card with cream text. In dark: amber card with black text. */}
        {nextSession && (
          <div
            className="flex items-center justify-between flex-wrap gap-4 rounded-[18px] px-6 py-5 mb-9 cursor-pointer"
            style={{ background: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
            onClick={() => onSelectSession(nextSession.id)}
          >
            <div className="min-w-0">
              <div
                className="text-[12px] font-medium mb-1.5 tracking-[0.04em]"
                style={{ color: 'var(--accent-2)' }}
              >
                Continue where you left off
              </div>
              <div className="text-[18px] font-semibold tracking-tight truncate">
                {nextSession.title}
              </div>
              <div className="text-[13px] mt-1" style={{ color: 'var(--cta-fg-muted)' }}>
                {formatDateShort(nextSession.date)} · {formatDuration(nextSession.duration)}
              </div>
            </div>
            <button
              onClick={e => { e.stopPropagation(); onSelectSession(nextSession.id); }}
              className="px-5 py-2.5 rounded-full text-[13.5px] font-semibold hover:opacity-90 transition"
              style={{ background: 'var(--cta-fg)', color: 'var(--cta-bg)' }}
            >
              Open notes
            </button>
          </div>
        )}

        {/* Recent meetings list */}
        {recentSessions.length > 0 && (
          <>
            <div className="text-[13px] text-[var(--text-tertiary)] mb-2 tracking-[0.02em]">
              Recent meetings
            </div>
            <ul className="list-none p-0 m-0">
              {recentSessions.map(rec => {
                const openActions = (rec.analysis?.actionPoints ?? []).filter((_, i) =>
                  !doneIds.has(`${rec.id}-${i}`)
                ).length;
                const owner = user.name;
                return (
                  <li
                    key={rec.id}
                    onClick={() => onSelectSession(rec.id)}
                    className="grid items-center gap-4 px-4 py-3.5 -mx-4 rounded-xl cursor-pointer hover:bg-[var(--bg-sunken)] transition"
                    style={{ gridTemplateColumns: '80px 1fr auto' }}
                  >
                    <div className="text-[12.5px] text-[var(--text-tertiary)] font-medium">
                      {formatDateShort(rec.date)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[14.5px] font-medium text-[var(--text-primary)] truncate">
                        {rec.title}
                      </div>
                      <div className="text-[12.5px] text-[var(--text-tertiary)] mt-0.5">
                        {formatDuration(rec.duration)}
                        {openActions > 0 && ` · ${openActions} action${openActions > 1 ? 's' : ''}`}
                      </div>
                    </div>
                    <div className="flex items-center">
                      <span
                        className="inline-flex items-center justify-center w-7 h-7 rounded-full text-[11px] font-semibold text-white border-2"
                        style={{
                          background: colorFor(owner),
                          borderColor: 'var(--bg-elevated)',
                        }}
                      >
                        {initialsOf(owner)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {/* Connect your AI assistant — Aligned's MCP server works with Claude
           (one-click deep link), ChatGPT and Grok (manual steps + copy URL).
           Only worth pitching once there's data for the assistant to see. */}
        {completedRecordings.length > 0 && (
          <ConnectAssistantCard />
        )}

        {/* Empty state */}
        {completedRecordings.length === 0 && (
          <EmptyState
            compact
            tone="amber"
            title="No sessions yet"
            description="Start your first recording to see insights, action items, and strategic analysis here."
            icon={
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
              </svg>
            }
            action={{ label: 'Start Recording', onClick: onStartNew }}
          />
        )}

        </>
        )}
      </div>
    </div>
  );
};

const ConnectAssistantCard: React.FC = () => {
  const [active, setActive] = useState<AssistantId>('claude');
  const [copied, setCopied] = useState(false);
  const a = ASSISTANTS[active];

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(MCP_SERVER_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked — the URL is visible and selectable anyway */
    }
  };

  return (
    <div className="glass-card rounded-[18px] px-6 py-5 mt-9">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div
            className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
            style={{ background: 'var(--accent-soft)' }}
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="var(--accent)" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3m-9 3h12a1 1 0 011 1v2a5 5 0 01-5 5h-4a5 5 0 01-5-5v-2a1 1 0 011-1z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 16v4m-3 0h6" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-[var(--text-primary)]">
              Connect your AI assistant
            </div>
            <div className="text-[13px] text-[var(--text-tertiary)] mt-0.5">{a.blurb}</div>
          </div>
        </div>

        <div role="tablist" aria-label="AI assistant" className="flex gap-1 p-1 rounded-full bg-[var(--bg-sunken)] shrink-0">
          {(Object.keys(ASSISTANTS) as AssistantId[]).map((id) => (
            <button
              key={id}
              role="tab"
              aria-selected={active === id}
              onClick={() => { setActive(id); setCopied(false); }}
              className="px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold transition"
              style={
                active === id
                  ? { background: 'var(--accent)', color: 'var(--accent-fg)' }
                  : { color: 'var(--text-tertiary)' }
              }
            >
              {ASSISTANTS[id].label}
            </button>
          ))}
        </div>
      </div>

      {a.steps && (
        <>
          <ol className="mt-4 space-y-1.5 list-decimal pl-5 text-[13px] text-[var(--text-secondary)]">
            {a.steps.map((s) => <li key={s}>{s}</li>)}
          </ol>
          <div className="mt-3 flex items-center gap-2 flex-wrap">
            <code className="px-3 py-1.5 rounded-lg text-[12.5px] text-[var(--text-primary)] bg-[var(--bg-sunken)] select-all break-all">
              {MCP_SERVER_URL}
            </code>
            <button
              onClick={copyUrl}
              className="px-3 py-1.5 rounded-lg text-[12.5px] font-semibold border border-[var(--border)] text-[var(--text-primary)] hover:opacity-80 transition"
            >
              {copied ? 'Copied ✓' : 'Copy URL'}
            </button>
          </div>
        </>
      )}

      <div className="mt-4 flex items-center justify-between flex-wrap gap-3">
        <div className="text-[11px] text-[var(--text-tertiary)]">{a.note}</div>
        <button
          onClick={() => window.open(a.openUrl, '_blank', 'noopener,noreferrer')}
          className="px-5 py-2.5 rounded-full text-[13.5px] font-semibold hover:opacity-90 active:scale-[0.98] transition shrink-0"
          style={{ background: 'var(--accent)', color: 'var(--accent-fg)' }}
        >
          {a.openLabel}
        </button>
      </div>
    </div>
  );
};

export default HomeView;
