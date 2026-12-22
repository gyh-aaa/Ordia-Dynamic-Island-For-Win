import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Job, HuaweiUploadJob } from '../shared/types';
import { taskKind, type Task, type TaskTab } from './tasks';

type Outcome = { tab: TaskTab; key: string; title: string; failed: boolean; count: number; at: number };

// Compare snapshots rather than reporting previously completed jobs on startup.
export function useOutcome(jobs: Job[], uploads: HuaweiUploadJob[]) {
  const last = useRef<Map<string, string> | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  useLayoutEffect(() => {
    const next = new Map<string, string>();
    const changes: Outcome[] = [];
    const collect = (tab: TaskTab, tasks: Task[]) => {
      for (const task of tasks) {
        const id = tab + task.key;
        const stamp = task.status + (task.updatedAt ?? '');
        next.set(id, stamp);
        if (last.current && last.current.get(id) !== stamp && (task.status === 'failed' || task.status === 'done')) {
          changes.push({ tab, key: task.key, title: task.group.title, failed: task.status === 'failed', count: 1, at: Date.now() });
        }
      }
    };
    collect('downloads', jobs);
    collect('uploads', uploads);
    last.current = next;
    if (changes.length) {
      const latest = changes.find(change => change.failed) ?? changes[0];
      latest.count = changes.filter(change => change.failed === latest.failed && change.tab === latest.tab).length;
      setOutcome(prev => {
        if (!prev || latest.at - prev.at > 1250) return latest;
        if (prev.failed && !latest.failed) return prev;
        return prev.tab === latest.tab && prev.failed === latest.failed ? { ...latest, count: latest.count + prev.count } : latest;
      });
    }
  }, [jobs, uploads]);
  useEffect(() => {
    if (!outcome) return;
    const timeout = window.setTimeout(() => setOutcome(null), outcome.failed ? 3500 : 2000);
    return () => window.clearTimeout(timeout);
  }, [outcome]);
  return outcome;
}

export function useDownloadRates(running: Job[]) {
  const latest = useRef(running);
  const [rates, setRates] = useState(new Map<string, number>());
  useLayoutEffect(() => { latest.current = running; }, [running]);
  const active = running.length > 0;
  useEffect(() => {
    if (!active) return;
    let start = performance.now();
    let bytes = new Map(latest.current.map(job => [job.key, job.received]));
    const timer = window.setInterval(() => {
      const now = performance.now();
      const rates = new Map<string, number>();
      for (const job of latest.current) {
        const previous = bytes.get(job.key);
        if (previous !== undefined && job.received > previous && job.stage.includes('下载')) {
          rates.set(job.key, (job.received - previous) * 1000 / (now - start));
        }
      }
      start = now;
      bytes = new Map(latest.current.map(job => [job.key, job.received]));
      setRates(rates);
    }, 900);
    return () => { window.clearInterval(timer); setRates(new Map()); };
  }, [active]);
  return rates;
}

export function speed(rate?: number) {
  if (!rate) return '';
  return rate >= 1048576 ? (rate / 1048576).toFixed(1) + ' MB/s' : Math.ceil(rate / 1024) + ' KB/s';
}

export function activity<T extends Task>(tasks: T[]) {
  const running = tasks.filter(task => task.status === 'running');
  const attention = tasks.filter(task => taskKind(task) === 'attention');
  const paused = tasks.filter(task => task.status === 'paused');
  const queued = tasks.filter(task => task.status === 'queued');
  return { running, attention, queued, preview: [...running, ...attention, ...paused, ...queued].slice(0, 3) };
}
