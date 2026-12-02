// Read NDJSON emitted by a separately authorized staging observer.
// Each line records one direction probe and any newly observed event IDs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [path, start, end] = process.argv.slice(2);
const dayMs = 24 * 60 * 60 * 1000;
const maxGapMs = 5 * 60 * 1000;
const apps = ['STY', 'TRN', 'WIS', 'TRP'];
const started = Date.parse(start);
const ended = Date.parse(end);
assert.ok(path && Number.isFinite(started) && ended - started === dayMs && ended <= Date.now(),
  'Supply NDJSON and an elapsed 24-hour UTC interval');
const directions = new Map(apps.flatMap(from => apps.filter(to => to !== from)
  .map(to => [from + '→' + to, { probes: [], events: new Map() }])));
const lines = (await readFile(path, 'utf8')).split(/\r?\n/).filter(Boolean);
for (const line of lines) {
  const { from, to, observedAt, ok, events } = JSON.parse(line);
  const direction = directions.get(from + '→' + to);
  const observed = Date.parse(observedAt);
  assert.ok(direction && observed >= started && observed <= ended && typeof ok === 'boolean' && Array.isArray(events),
    'Invalid direction probe');
  assert.ok(ok || events.length === 0, 'A failed probe cannot confirm delivery');
  direction.probes.push({ observed, ok });
  for (const { id, committedAt } of events) {
    const committed = Date.parse(committedAt);
    assert.ok(typeof id === 'string' && id.length > 0 && Number.isFinite(committed) && committed <= observed,
      'Invalid event timestamps or ID');
    if (committed < started) continue;
    const previous = direction.events.get(id);
    assert.ok(!previous || previous.committed === committed, 'Conflicting timestamps for an event ID');
    if (!previous || observed < previous.observed) direction.events.set(id, { committed, observed });
  }
}

const report = Array.from(directions, ([direction, { probes, events }]) => {
  probes.sort((a, b) => a.observed - b.observed);
  const timestamps = [started, ...probes.map(({ observed }) => observed), ended];
  const largestGapMs = Math.max(...timestamps.slice(1).map((time, index) => time - timestamps[index]));
  const lags = [...events.values()].map(({ committed, observed }) => observed - committed).sort((a, b) => a - b);
  return {
    direction,
    observations: probes.length,
    failedProbes: probes.filter(probe => !probe.ok).length,
    largestGapMs,
    uniqueDeliveredEvents: lags.length,
    p95Ms: lags.length ? lags[Math.ceil(0.95 * lags.length) - 1] : null,
    complete: largestGapMs <= maxGapMs && lags.length > 0,
  };
});
const complete = report.every(row => row.complete);
console.log(JSON.stringify({ start, end, complete, directions: report }, null, 2));
if (!complete) process.exitCode = 1;
