import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Arm, Bat, Game, Lines, Report, Team } from './types';
import { Button, Card } from './ui';
import historical from './historical.json';

function Table({ labels, children }: { labels: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-right text-sm tabular-nums [&_td]:px-2 [&_td]:py-2 [&_td:first-child]:text-left [&_tr]:border-b [&_tr]:border-slate-200 dark:[&_tr]:border-slate-800">
        <thead>
          <tr>
            {labels.map((label) => (
              <th className="p-2 text-xs font-medium text-slate-500 first:text-left" key={label}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function ip(outs: number) {
  return Math.floor(outs / 3) + '.' + (outs % 3);
}
function rate(n: number, d: number) {
  return d ? (n / d).toFixed(3) : '–';
}
function PlayerLines({ team, lines, order }: { team: Team; lines: Lines; order?: number[] }) {
  return (
    <Card className="space-y-3">
      <h3 className="font-bold">{team.name}</h3>
      <Table
        labels={[
          'Batting',
          'AB',
          'R',
          'H',
          '2B',
          '3B',
          'HR',
          'RBI',
          'BB',
          'K',
          'SB',
          'CS',
          'AVG',
          'OBP',
          'SLG',
        ]}
      >
        {(order ?? lines.batters.map((_, i) => i)).map((i) => {
          const b = lines.batters[i];
          return (
            <tr key={i}>
              <td>{team.bats[i].name}</td>
              <td>{b.ab}</td>
              <td>{b.r}</td>
              <td>{b.h}</td>
              <td>{b.doubles}</td>
              <td>{b.triples}</td>
              <td>{b.hr}</td>
              <td>{b.rbi}</td>
              <td>{b.bb}</td>
              <td>{b.k}</td>
              <td>{b.sb}</td>
              <td>{b.cs}</td>
              <td>{rate(b.h, b.ab)}</td>
              <td>{rate(b.h + b.bb + b.hbp, b.ab + b.bb + b.hbp + b.sf)}</td>
              <td>{rate(b.tb, b.ab)}</td>
            </tr>
          );
        })}
      </Table>
      <Table labels={['Pitching', 'IP', 'P', 'BF', 'H', 'R', 'ER', 'BB', 'K', 'HR', 'ERA', 'WHIP']}>
        {lines.pitchers.map((a, i) =>
          a.bf || a.pitches || a.outs ? (
            <tr key={i}>
              <td>{team.arms[i].name}</td>
              <td>{ip(a.outs)}</td>
              <td>{a.pitches}</td>
              <td>{a.bf}</td>
              <td>{a.h}</td>
              <td>{a.r}</td>
              <td>{a.er}</td>
              <td>{a.bb}</td>
              <td>{a.k}</td>
              <td>{a.hr}</td>
              <td>{rate(27 * a.er, a.outs)}</td>
              <td>{rate(3 * (a.bb + a.h), a.outs)}</td>
            </tr>
          ) : null,
        )}
      </Table>
    </Card>
  );
}

export function BoxScore({ game, teams }: { game: Game; teams: Team[] }) {
  const innings = Array.from({ length: Math.max(9, game.inning) }, (_, i) => String(i + 1));
  return (
    <div className="space-y-3">
      <Card>
        <Table labels={['Team', ...innings, 'R', 'H', 'E']}>
          {game.sides.map((s, i) => (
            <tr key={i}>
              <td>{teams[i].code}</td>
              {innings.map((n, j) => (
                <td key={n}>{s.innings[j] ?? (game.done ? '×' : '–')}</td>
              ))}
              <td className="font-bold">{s.score}</td>
              <td>{s.hits}</td>
              <td>{s.errors}</td>
            </tr>
          ))}
        </Table>
      </Card>
      {teams.map((team, i) => (
        <PlayerLines key={i} team={team} lines={game.sides[i]} order={game.sides[i].order} />
      ))}
    </div>
  );
}

function totals<T extends Record<string, number>>(rows: T[]) {
  return Object.fromEntries(
    Object.keys(rows[0]).map((k) => [k, rows.reduce((n, r) => n + r[k], 0)]),
  ) as T;
}

function Compare({ report }: { report: Report }) {
  const b = totals<Bat>(report.teams.map((t) => t.batting));
  const a = totals<Arm>(report.teams.map((t) => t.pitching));
  const games = 2 * report.games;
  const obp = (b.h + b.bb + b.hbp) / (b.ab + b.bb + b.hbp + b.sf);
  const slg = b.tb / b.ab;
  const rows: [keyof typeof historical, string, number][] = [
    ['AVG', 'AVG', b.h / b.ab],
    ['OBP', 'OBP', obp],
    ['SLG', 'SLG', slg],
    ['OPS', 'OPS', obp + slg],
    ['K', 'K / PA', b.k / b.pa],
    ['BB', 'BB / PA', b.bb / b.pa],
    ['HR', 'HR / PA', b.hr / b.pa],
    ['ERA', 'ERA', (27 * a.er) / a.outs],
    ['WHIP', 'WHIP', (3 * (a.h + a.bb)) / a.outs],
    ['BABIP', 'BABIP', (b.h - b.hr) / (b.ab - b.k - b.hr + b.sf)],
    ['runs', 'Runs / team-game', b.r / games],
    ['pitches', 'Pitches / team-game', a.pitches / games],
    ['SB', 'Steal success', b.sb / (b.sb + b.cs)],
    ['DP', 'DP / team-game', report.teams.reduce((s, t) => s + t.dp, 0) / games],
    ['errors', 'Errors / team-game', report.teams.reduce((s, t) => s + t.errors, 0) / games],
    ['EV', 'Exit velocity (mph)', report.hist.ev_sum / report.hist.batted],
    ['LA', 'Launch angle (°)', report.hist.angle_sum / report.hist.batted],
    ['tail', '10+ run fraction', report.runs.slice(10).reduce((s, n) => s + n, 0) / games],
    ['shutout', 'Shutout fraction', report.runs[0] / games],
  ];
  return (
    <Card>
      <h3 className="mb-2 font-bold">League comparison</h3>
      <Table labels={['Measure', 'Sim', 'MLB 2025', 'Difference']}>
        {rows.map(([key, name, value]) => (
          <tr key={key}>
            <td>{name}</td>
            <td>{value.toFixed(3)}</td>
            <td>{historical[key].toFixed(3)}</td>
            <td>{(value - historical[key]).toFixed(3)}</td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

export function Results({ report, teams }: { report: Report; teams: Team[] }) {
  const active = report.teams
    .map((t, i) => ({ ...t, index: i }))
    .filter((t) => t.games)
    .sort((a, b) => b.wins - a.wins);
  const [selected, setSelected] = useState(active[0].index);
  const max = Math.max(...report.runs);
  return (
    <div className="space-y-3">
      <Card>
        <div className="flex flex-wrap justify-between gap-2 text-sm">
          <strong>{report.games.toLocaleString()} games</strong>
          <span>
            {(report.elapsed / 1000).toFixed(2)} s ·{' '}
            {Math.round((1000 * report.games) / Math.max(1, report.elapsed)).toLocaleString()}{' '}
            games/s
          </span>
          <span>{((100 * report.home_wins) / report.games).toFixed(1)}% home wins</span>
          <span>{report.extras.toLocaleString()} extra-inning games</span>
        </div>
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          {report.hist.mix.map((value, i) => (
            <span key={i}>
              {
                [
                  'Four-seam',
                  'Sinker',
                  'Cutter',
                  'Slider',
                  'Sweeper',
                  'Curve',
                  'Change',
                  'Splitter',
                ][i]
              }{' '}
              {((100 * value) / report.hist.mix.reduce((a, b) => a + b, 0)).toFixed(1)}%
            </span>
          ))}
        </div>
        <h3 className="mt-4 text-xs text-slate-500">Runs per team-game</h3>
        <div className="mt-2 flex h-28 items-end gap-1">
          {report.runs.map((n, i) => (
            <div
              key={i}
              title={n + ' team-games'}
              className="flex h-full flex-1 flex-col justify-end text-center text-[10px]"
            >
              <div
                className="mb-1 rounded-t-sm bg-emerald-500"
                style={{ height: (85 * n) / max + '%' }}
              />
              {i === 20 ? '20+' : i}
            </div>
          ))}
        </div>
      </Card>
      <div className="grid items-start gap-3 lg:grid-cols-2">
        <Card className="max-h-[42rem] overflow-auto">
          <h3 className="mb-2 font-bold">{active.length > 2 ? 'Standings' : 'Matchup results'}</h3>
          <Table labels={['Team', 'W', 'L', 'Win %', 'R', 'RA']}>
            {active.map((t) => (
              <tr key={t.index} className={selected === t.index ? 'bg-emerald-500/10' : ''}>
                <td>
                  <Button
                    className="min-h-6 px-1 text-xs underline"
                    variant="ghost"
                    onClick={() => setSelected(t.index)}
                  >
                    {teams[t.index].code}
                  </Button>
                </td>
                <td>{t.wins}</td>
                <td>{t.games - t.wins}</td>
                <td>{((100 * t.wins) / t.games).toFixed(1)}</td>
                <td>{t.batting.r}</td>
                <td>{t.pitching.r}</td>
              </tr>
            ))}
          </Table>
        </Card>
        <Compare report={report} />
      </div>
      <PlayerLines team={teams[selected]} lines={report.teams[selected]} />
    </div>
  );
}
