import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { GroupStandingRow, PublicBracket, PublicGroupStandings, PublicMatch } from '../types';
import { GoldenBootShowcase } from '../components/GoldenBootShowcase';
import { BarChart3, HelpCircle, FileDown, Check, Loader2, Trophy, Search, Flame, Target } from 'lucide-react';
import { useLiveUpdates } from '../hooks/useLiveUpdates';

interface StagePlacement {
  tier: number;
  label: string;
}

interface RankedTeamRow extends GroupStandingRow {
  group_name: string;
  overall_rank: number;
  stage_tier: number;
  stage_label: string;
}

const STAGE_TIERS: Array<{ keys: string[]; tier: number; label: string }> = [
  { keys: ['quarter-final', 'quarter final'], tier: 4, label: 'QUARTER-FINAL' },
  { keys: ['semi-final', 'semi final'], tier: 5, label: 'SEMI-FINAL' },
  { keys: ['third-place', 'third place', '3rd'], tier: 5, label: 'SEMI-FINAL' },
  { keys: ['round of 16', 'r16'], tier: 3, label: 'ROUND OF 16' },
  { keys: ['preliminary'], tier: 2, label: 'PRELIM ROUND' },
];

function buildStagePlacementMap(bracket: PublicBracket | null): Map<number, StagePlacement> {
  const map = new Map<number, StagePlacement>();
  if (!bracket) return map;

  const setPlacement = (teamId: number | null | undefined, tier: number, label: string) => {
    if (!teamId) return;
    const prev = map.get(teamId);
    if (!prev || tier > prev.tier) {
      map.set(teamId, { tier, label });
    }
  };

  // Collect all knockout matches from either bracket.rounds or top-level stage keys
  const allMatches: Array<{ stageName: string; match: PublicMatch }> = [];
  const rawBracket = bracket as unknown as Record<string, any>;

  if (Array.isArray(bracket.rounds)) {
    for (const r of bracket.rounds) {
      for (const m of r.matches || []) {
        allMatches.push({ stageName: r.round_name || m.stage || '', match: m });
      }
    }
  } else if (bracket.rounds && typeof bracket.rounds === 'object') {
    for (const [stageName, list] of Object.entries(bracket.rounds as Record<string, PublicMatch[]>)) {
      if (Array.isArray(list)) {
        for (const m of list) {
          allMatches.push({ stageName, match: m });
        }
      }
    }
  }

  for (const key of ['Preliminary Round', 'Round of 16', 'Quarter-Final', 'Semi-Final', 'Third-Place Playoff', 'Final']) {
    const list = rawBracket[key];
    if (Array.isArray(list)) {
      for (const m of list) {
        allMatches.push({ stageName: key, match: m });
      }
    }
  }

  for (const { stageName, match } of allMatches) {
    const norm = (stageName || match.stage || '').toLowerCase();
    const isFinal = norm === 'final' || (norm.includes('final') && !norm.includes('semi') && !norm.includes('quarter') && !norm.includes('third'));
    const isThird = norm.includes('third') || match.bracket_slot === '3RD';

    if (isFinal) {
      if (match.winner_id) {
        setPlacement(match.winner_id, 8, 'CHAMPION');
        const loserId = match.winner_id === match.team_a_id ? match.team_b_id : match.team_a_id;
        setPlacement(loserId, 7, 'RUNNER-UP');
      } else {
        setPlacement(match.team_a_id, 7, 'FINALIST');
        setPlacement(match.team_b_id, 7, 'FINALIST');
      }
      continue;
    }

    if (isThird) {
      if (match.winner_id) {
        setPlacement(match.winner_id, 6, '3RD PLACE');
        const loserId = match.winner_id === match.team_a_id ? match.team_b_id : match.team_a_id;
        setPlacement(loserId, 5, '4TH PLACE');
      } else {
        setPlacement(match.team_a_id, 5, 'SEMI-FINAL');
        setPlacement(match.team_b_id, 5, 'SEMI-FINAL');
      }
      continue;
    }

    const matchedStage = STAGE_TIERS.find((s) => s.keys.some((k) => norm.includes(k)));
    if (matchedStage) {
      setPlacement(match.team_a_id, matchedStage.tier, matchedStage.label);
      setPlacement(match.team_b_id, matchedStage.tier, matchedStage.label);
    }
  }

  return map;
}

function getStageBadgeClass(tier: number): string {
  if (tier >= 8) return 'bg-amber-500/25 text-amber-300 border-amber-400/60';
  if (tier === 7) return 'bg-amber-950/60 text-amber-300 border-amber-500/40';
  if (tier === 6) return 'bg-orange-500/20 text-orange-300 border-orange-400/50';
  if (tier === 5) return 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40';
  if (tier === 4) return 'bg-sky-950/60 text-sky-300 border-sky-500/40';
  if (tier === 3) return 'bg-purple-950/60 text-purple-300 border-purple-500/40';
  if (tier === 2) return 'bg-rose-950/50 text-rose-300 border-rose-500/30';
  return 'bg-neutral-900 text-neutral-400 border-neutral-800';
}

export const StandingsPage: React.FC = () => {
  const [standings, setStandings] = useState<PublicGroupStandings[]>([]);
  const [bracket, setBracket] = useState<PublicBracket | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [pdfExportSuccess, setPdfExportSuccess] = useState(false);

  const loadStandings = async () => {
    try {
      const [standingsData, bracketData] = await Promise.all([
        api.getStandings(),
        api.getBracket().catch(() => null),
      ]);
      setStandings(standingsData);
      setBracket(bracketData);
    } catch (err) {
      console.error('Failed to load standings', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStandings();
  }, []);

  useLiveUpdates((evt) => {
    const evType = evt.event || (evt as any).type;
    if (['standings_updated', 'result_updated', 'match_updated', 'knockout_updated'].includes(evType)) {
      loadStandings();
    }
  });

  // Flatten all groups into a unified Team Ranking sorted by Stage Reached -> PTS -> GD -> GF -> W -> Name
  const rankedTeams = useMemo<RankedTeamRow[]>(() => {
    const stageMap = buildStagePlacementMap(bracket);
    const all: Array<GroupStandingRow & { group_name: string; stage_tier: number; stage_label: string }> = [];

    for (const grp of Array.isArray(standings) ? standings : []) {
      for (const row of grp.standings || []) {
        const placement = stageMap.get(row.team_id) || { tier: 1, label: 'GROUP STAGE' };
        all.push({
          ...row,
          group_name: grp.group_name,
          stage_tier: placement.tier,
          stage_label: placement.label,
        });
      }
    }

    all.sort((a, b) => {
      if (b.stage_tier !== a.stage_tier) return b.stage_tier - a.stage_tier;
      if (b.points !== a.points) return b.points - a.points;
      if (b.goal_difference !== a.goal_difference) return b.goal_difference - a.goal_difference;
      if (b.goals_for !== a.goals_for) return b.goals_for - a.goals_for;
      if (b.won !== a.won) return b.won - a.won;
      return a.team_name.localeCompare(b.team_name);
    });

    return all.map((row, index) => ({
      ...row,
      overall_rank: index + 1,
    }));
  }, [standings, bracket]);

  const filteredTeams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rankedTeams;
    return rankedTeams.filter(
      (t) =>
        t.team_name.toLowerCase().includes(q) ||
        t.stage_label.toLowerCase().includes(q) ||
        `group ${t.group_name}`.toLowerCase().includes(q) ||
        t.group_name.toLowerCase() === q
    );
  }, [rankedTeams, searchQuery]);

  const leader = rankedTeams[0];
  const bestGdTeam = useMemo(() => {
    if (rankedTeams.length === 0) return null;
    return [...rankedTeams].sort((a, b) => b.goal_difference - a.goal_difference || b.points - a.points)[0];
  }, [rankedTeams]);
  const topScoringTeam = useMemo(() => {
    if (rankedTeams.length === 0) return null;
    return [...rankedTeams].sort((a, b) => b.goals_for - a.goals_for || b.points - a.points)[0];
  }, [rankedTeams]);

  const handleExportAllPdf = async () => {
    if (isExportingPdf || standings.length === 0) return;
    try {
      setIsExportingPdf(true);
      const { exportAllStandingsPdf } = await import('../utils/standingsPdf');
      exportAllStandingsPdf(standings);
      setPdfExportSuccess(true);
      setTimeout(() => setPdfExportSuccess(false), 2500);
    } catch (err) {
      console.error('Failed to export standings PDF', err);
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      {/* Header Banner */}
      <div className="mb-10 relative rounded-2xl overflow-hidden border border-amber-400/30 bg-gradient-to-r from-[#080c16] via-[#050810] to-[#04060B] p-6 sm:p-8 shadow-2xl flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div className="absolute right-0 top-0 bottom-0 w-full sm:w-2/3 opacity-30 sm:opacity-50 pointer-events-none">
          <img
            src="/assets/backgrounds/lionel-messi-world-3840x2160-19207.jpg"
            alt="Messi Jersey #10 Reaching to Heavens"
            className="w-full h-full object-cover object-center filter contrast-125"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#04060B] via-[#04060B]/80 to-transparent" />
        </div>
        <div className="relative z-10">
          <div className="flex items-center space-x-2 text-xs font-mono uppercase tracking-widest text-amber-400 mb-2">
            <BarChart3 className="w-4 h-4 text-amber-400" />
            <span>TOURNAMENT RANKINGS · STAGE REACHED, POINTS & GOAL DIFFERENCE</span>
          </div>
          <h1 className="font-display text-4xl sm:text-5xl text-white tracking-wider">
            TEAM RANKINGS
          </h1>
          <p className="text-sm text-neutral-300 mt-2 max-w-xl">
            Overall tournament rankings across all {rankedTeams.length || ''} competing clubs, prioritized by
            furthest Tournament Stage reached, then Group Points, Goal Difference, and Goals Scored.
          </p>
        </div>

        {/* PDF Exporter Button */}
        <div className="shrink-0 flex items-center relative z-10">
          <button
            type="button"
            onClick={handleExportAllPdf}
            disabled={isExportingPdf || loading || standings.length === 0}
            className={`inline-flex items-center space-x-2.5 px-4 py-2.5 rounded text-xs font-mono font-bold uppercase tracking-wider transition-all duration-200 border cursor-pointer shadow-md select-none ${
              pdfExportSuccess
                ? 'bg-emerald-950/90 text-emerald-300 border-emerald-600/80 shadow-emerald-900/30'
                : 'bg-neutral-900 hover:bg-neutral-800 text-white hover:text-brand-red border-neutral-700 hover:border-brand-red/60'
            } disabled:opacity-50 disabled:cursor-not-allowed`}
            title="Download complete tournament standings document as PDF"
            aria-label="Export standings as PDF"
          >
            {isExportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin text-brand-red" />
            ) : pdfExportSuccess ? (
              <Check className="w-4 h-4 text-emerald-400" />
            ) : (
              <FileDown className="w-4 h-4 text-brand-red" />
            )}
            <span>
              {pdfExportSuccess ? 'RANKINGS PDF DOWNLOADED' : 'EXPORT RANKINGS (PDF)'}
            </span>
          </button>
        </div>
      </div>

      {/* Highlights Bar */}
      {!loading && rankedTeams.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
          {leader && (
            <div className="bg-[#121212] border border-amber-500/40 rounded-xl p-4 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-widest text-amber-400 block">
                  #1 RANKED LEADER
                </span>
                <span className="font-display text-2xl text-white tracking-wide block mt-0.5">
                  {leader.team_name}
                </span>
                <span className="text-xs font-mono text-neutral-400">
                  {leader.stage_label} · {leader.points} PTS · GD {leader.goal_difference >= 0 ? `+${leader.goal_difference}` : leader.goal_difference}
                </span>
              </div>
              <div className="w-10 h-10 rounded-lg bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-400">
                <Trophy className="w-5 h-5" />
              </div>
            </div>
          )}
          {bestGdTeam && (
            <div className="bg-[#121212] border border-emerald-500/30 rounded-xl p-4 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-widest text-emerald-400 block">
                  BEST GOAL DIFFERENCE
                </span>
                <span className="font-display text-2xl text-white tracking-wide block mt-0.5">
                  {bestGdTeam.team_name}
                </span>
                <span className="text-xs font-mono text-neutral-400">
                  GD {bestGdTeam.goal_difference >= 0 ? `+${bestGdTeam.goal_difference}` : bestGdTeam.goal_difference} ({bestGdTeam.goals_for} GF / {bestGdTeam.goals_against} GA)
                </span>
              </div>
              <div className="w-10 h-10 rounded-lg bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center text-emerald-400">
                <Target className="w-5 h-5" />
              </div>
            </div>
          )}
          {topScoringTeam && (
            <div className="bg-[#121212] border border-rose-500/30 rounded-xl p-4 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-widest text-rose-400 block">
                  TOP ATTACKING TEAM
                </span>
                <span className="font-display text-2xl text-white tracking-wide block mt-0.5">
                  {topScoringTeam.team_name}
                </span>
                <span className="text-xs font-mono text-neutral-400">
                  {topScoringTeam.goals_for} Goals Scored in {topScoringTeam.played} Group Matches
                </span>
              </div>
              <div className="w-10 h-10 rounded-lg bg-rose-500/15 border border-rose-400/40 flex items-center justify-center text-rose-400">
                <Flame className="w-5 h-5" />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Search Bar */}
      {!loading && rankedTeams.length > 0 && (
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative w-full sm:max-w-xs">
            <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by team, stage, or group..."
              className="w-full pl-9 pr-3 py-2 bg-[#121212] border border-[#262626] focus:border-amber-400/60 rounded-lg text-xs font-mono text-white placeholder-neutral-500 focus:outline-none"
            />
          </div>
          <span className="text-xs font-mono text-neutral-400">
            Showing <strong className="text-white">{filteredTeams.length}</strong> of {rankedTeams.length} teams
          </span>
        </div>
      )}

      {/* Unified Team Ranking Table */}
      {loading ? (
        <div className="text-center py-20 font-mono text-sm text-neutral-500">
          Calculating team rankings...
        </div>
      ) : (
        <div className="bg-[#121212] border border-[#222222] rounded-xl overflow-hidden shadow-2xl">
          <div className="px-5 py-3.5 bg-black/60 border-b border-[#1f1f1f] flex items-center justify-between">
            <div className="flex items-center space-x-2.5">
              <span className="w-2.5 h-2.5 bg-amber-400 inline-block" />
              <h2 className="font-display text-xl tracking-wider text-white uppercase">
                OVERALL TEAM RANKING
              </h2>
            </div>
            <span className="text-[11px] font-mono text-neutral-400 uppercase tracking-widest hidden sm:inline">
              SORTED BY STAGE REACHED → PTS → GD → GF
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#222222] bg-[#161616]/70 text-[11px] font-mono uppercase tracking-wider text-neutral-400">
                  <th className="py-3 px-3 text-center w-14">RANK</th>
                  <th className="py-3 px-4">CLUB / TEAM</th>
                  <th className="py-3 px-3 text-center">STAGE REACHED</th>
                  <th className="py-3 px-2 text-center w-10">MP</th>
                  <th className="py-3 px-2 text-center w-10">W</th>
                  <th className="py-3 px-2 text-center w-10">D</th>
                  <th className="py-3 px-2 text-center w-10">L</th>
                  <th className="py-3 px-2 text-center w-12 hidden sm:table-cell">GF</th>
                  <th className="py-3 px-2 text-center w-12 hidden sm:table-cell">GA</th>
                  <th className="py-3 px-2 text-center w-12">GD</th>
                  <th className="py-3 px-3 text-center w-14 font-bold text-white">PTS</th>
                  <th className="py-3 px-3 text-center w-24 hidden md:table-cell">FORM</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1c1c1c] font-sans">
                {filteredTeams.map((row) => {
                  const rank = row.overall_rank;
                  const isTop1 = rank === 1;
                  const isTop3 = rank <= 3;
                  const formList = Array.isArray(row.form)
                    ? row.form
                    : typeof row.form === 'string'
                    ? row.form.split('')
                    : [];

                  return (
                    <tr
                      key={row.team_id}
                      className={`hover:bg-[#181818] transition-colors ${
                        isTop1
                          ? 'bg-amber-950/15'
                          : isTop3
                          ? 'bg-emerald-950/10'
                          : ''
                      }`}
                    >
                      {/* Rank */}
                      <td className="py-3 px-3 text-center font-mono text-xs font-bold">
                        <span
                          className={`inline-flex items-center justify-center w-7 h-7 rounded ${
                            rank === 1
                              ? 'bg-amber-500/25 text-amber-300 border border-amber-400/60'
                              : rank === 2
                              ? 'bg-neutral-300/15 text-neutral-200 border border-neutral-400/50'
                              : rank === 3
                              ? 'bg-orange-500/20 text-orange-300 border border-orange-400/50'
                              : 'text-neutral-400'
                          }`}
                        >
                          {rank}
                        </span>
                      </td>

                      {/* Team + Group Origin */}
                      <td className="py-3 px-4 font-medium text-white">
                        <div className="flex items-center space-x-2.5">
                          <div className="w-7 h-7 rounded-full bg-neutral-800 border border-neutral-700 flex items-center justify-center text-[10px] font-display text-neutral-300 shrink-0">
                            {row.team_name.substring(0, 2).toUpperCase()}
                          </div>
                          <span className="truncate max-w-[150px] sm:max-w-[240px]" title={row.team_name}>
                            {row.team_name}
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-neutral-900 border border-neutral-800 text-neutral-400 shrink-0">
                            GRP {row.group_name}
                          </span>
                        </div>
                      </td>

                      {/* Stage Reached */}
                      <td className="py-3 px-3 text-center">
                        <span
                          className={`inline-block text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded border whitespace-nowrap ${getStageBadgeClass(
                            row.stage_tier
                          )}`}
                        >
                          {row.stage_label}
                        </span>
                      </td>

                      {/* Stats */}
                      <td className="py-3 px-2 text-center font-mono text-xs tabular-nums text-neutral-300">
                        {row.played}
                      </td>
                      <td className="py-3 px-2 text-center font-mono text-xs tabular-nums text-neutral-300">
                        {row.won}
                      </td>
                      <td className="py-3 px-2 text-center font-mono text-xs tabular-nums text-neutral-400">
                        {row.drawn}
                      </td>
                      <td className="py-3 px-2 text-center font-mono text-xs tabular-nums text-neutral-400">
                        {row.lost}
                      </td>
                      <td className="py-3 px-2 text-center font-mono text-xs tabular-nums text-neutral-400 hidden sm:table-cell">
                        {row.goals_for}
                      </td>
                      <td className="py-3 px-2 text-center font-mono text-xs tabular-nums text-neutral-400 hidden sm:table-cell">
                        {row.goals_against}
                      </td>
                      <td
                        className={`py-3 px-2 text-center font-mono text-xs tabular-nums font-semibold ${
                          row.goal_difference > 0
                            ? 'text-emerald-400'
                            : row.goal_difference < 0
                            ? 'text-rose-400'
                            : 'text-neutral-400'
                        }`}
                      >
                        {row.goal_difference > 0 ? `+${row.goal_difference}` : row.goal_difference}
                      </td>
                      <td className="py-3 px-3 text-center font-mono text-sm tabular-nums font-bold text-white bg-black/30">
                        {row.points}
                      </td>

                      {/* Form */}
                      <td className="py-3 px-3 text-center hidden md:table-cell">
                        <div className="flex items-center justify-center space-x-1">
                          {formList.length > 0 ? (
                            formList.slice(-5).map((f, i) => (
                              <span
                                key={i}
                                className={`w-4 h-4 rounded text-[9px] font-mono font-bold flex items-center justify-center ${
                                  f === 'W'
                                    ? 'bg-emerald-600 text-white'
                                    : f === 'D'
                                    ? 'bg-neutral-600 text-neutral-200'
                                    : 'bg-rose-600 text-white'
                                }`}
                                title={f === 'W' ? 'Win' : f === 'D' ? 'Draw' : 'Loss'}
                              >
                                {f}
                              </span>
                            ))
                          ) : (
                            <span className="text-[10px] font-mono text-neutral-600">-</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Golden Boot Leaderboard Section */}
      <div className="mt-16">
        <GoldenBootShowcase />
      </div>

      {/* Ranking & Tie-breaker Protocol Callout */}
      <div className="mt-14 bg-[#121212] border border-[#222222] rounded-lg p-6 sm:p-8">
        <div className="flex items-center space-x-2 text-sm font-mono text-white mb-4">
          <HelpCircle className="w-4 h-4 text-brand-red" />
          <span className="font-bold uppercase tracking-wider">OFFICIAL TEAM RANKING PROTOCOL</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs font-mono text-neutral-400">
          <div className="bg-black/50 p-4 rounded border border-neutral-800">
            <span className="text-brand-red font-bold text-sm block mb-1">1. STAGE REACHED</span>
            <span>Champion &gt; Finalist &gt; 3rd &gt; Semi-Final &gt; QF &gt; R16 &gt; Prelim &gt; Group</span>
          </div>
          <div className="bg-black/50 p-4 rounded border border-neutral-800">
            <span className="text-brand-red font-bold text-sm block mb-1">2. TOTAL POINTS</span>
            <span>Group stage points (Win: 3 • Draw: 1 • Loss: 0)</span>
          </div>
          <div className="bg-black/50 p-4 rounded border border-neutral-800">
            <span className="text-brand-red font-bold text-sm block mb-1">3. GOAL DIFFERENCE</span>
            <span>Total goals scored minus goals conceded (GD)</span>
          </div>
          <div className="bg-black/50 p-4 rounded border border-neutral-800">
            <span className="text-brand-red font-bold text-sm block mb-1">4. GOALS SCORED</span>
            <span>Highest goals scored (GF), then total wins (W)</span>
          </div>
        </div>
      </div>
    </div>
  );
};
