import type { SimTab } from '../platform/simulated';

/** Invented pages on reserved .example names. Nothing here comes from a real browsing session. */
const p = (host: string, path: string, title: string, extra: Partial<SimTab> = {}): SimTab => ({ url: `https://${host}.example/${path}`, title, ...extra });

const TASKS: SimTab[][] = [
  [
    p('mail.campus', 'inbox', 'Inbox, Campus Mail', { pinned: true }),
    p('jobs.northwind', 'roles/ai-internship-summer', 'AI internship, summer 2027, Northwind Labs'),
    p('careers.lumen', 'openings/machine-learning-intern', 'Machine learning intern, Lumen Robotics'),
    p('jobs.northwind', 'interview/ai-internship-process', 'How our AI internship interviews work, Northwind Labs'),
    p('internboard', 'lists/ai-internships-open-now', 'AI internships open now, Internboard'),
    p('docs.workpad', 'd/internship-cover-letter', 'Internship cover letter draft, Workpad'),
    p('docs.workpad', 'd/cv-ai-engineer', 'CV for AI engineer internships, Workpad'),
    p('internboard', 'guides/portfolio-for-ml-interns', 'Portfolio tips for machine learning internships'),
    p('careers.lumen', 'faq/interns', 'Internship FAQ: visas, dates and pay, Lumen Robotics'),
    p('forum.devs', 't/ai-internship-timeline', 'When do AI internship applications close?, Dev Forum'),
    p('internboard', 'tracker', 'My internship application tracker, Internboard'),
    p('codehost', 'northwind/take-home/issues/12', 'Take-home task: clarify scoring for AI internship applicants, Issue 12, Codehost'),
    p('video.learnly', 'watch/mock-ml-interview', 'Mock machine learning internship interview, Learnly'),
  ],
  [
    p('lms.campus', 'cs-330/week-9', 'CS 330 Computer Networks, week 9'),
    p('netnotes', 'ospf/convergence-delay', 'Why OSPF convergence takes so long after a link failure'),
    p('netnotes', 'bgp/path-selection', 'BGP routing protocol: how a path is selected'),
    p('netnotes', 'rip/count-to-infinity', 'Count to infinity in the RIP routing protocol'),
    p('wiki.openbook', 'Link-state_routing_protocol', 'Link-state routing protocol, Openbook'),
    p('wiki.openbook', 'Distance-vector_routing_protocol', 'Distance-vector routing protocol, Openbook'),
    p('rfc.archive', 'ospf-v2', 'OSPF version 2 routing protocol specification'),
    p('video.learnly', 'watch/dijkstra-link-state', 'Dijkstra and link-state routing explained, Learnly'),
    p('codehost', 'campus-net/routing-lab', 'Routing lab: simulate OSPF and RIP routers, Codehost'),
    p('codehost', 'campus-net/routing-lab/issues/7', 'Router ignores triggered updates in RIP lab, Issue 7, Codehost'),
    p('forum.devs', 't/ospf-hello-timer', 'OSPF hello timer and dead interval tuning, Dev Forum'),
    p('docs.workpad', 'd/routing-assignment', 'Routing protocols assignment notes, Workpad'),
  ],
  [
    p('docs.reactkit', 'reference/use-effect', 'useEffect reference, React docs mirror'),
    p('forum.devs', 't/react-infinite-render-loop', 'React component stuck in an infinite render loop, Dev Forum'),
    p('forum.devs', 't/stale-closure-react-hooks', 'Stale closure when debugging React hooks, Dev Forum'),
    p('codehost', 'studio/board/issues/231', 'Debugging React hydration mismatch on the board page, Issue 231, Codehost'),
    p('codehost', 'studio/board/pull/240', 'Fix React state reset when switching boards, Pull request 240, Codehost'),
    p('docs.reactkit', 'learn/debugging-with-devtools', 'Debugging React with the profiler'),
    p('blog.frontside', 'react-render-traces', 'Reading React render traces without guessing'),
    p('video.learnly', 'watch/react-debugging-session', 'A React debugging session from start to finish, Learnly'),
    p('localboard', 'dev/board', 'Board, React dev build'),
    p('codehost', 'studio/board/actions/runs/88', 'React test run failed on main, Codehost'),
    p('music.wavelet', 'mix/deep-focus', 'Deep focus mix, Wavelet', { audible: true }),
    p('weather.now', 'islamabad', 'Weather this week'),
    p('recipes.homely', 'daal', 'Weeknight daal, Homely'),
  ],
];
/**
 * Real windows are rarely tidy, so the three tasks are spread over all of them.
 * Each letter takes the next page from that task's list.
 */
const DEAL = ['AAACABAACABCA', 'BBCBABBACBBA', 'CCBCACCBCCACB'];
export const DEMO_WINDOWS: SimTab[][] = (() => {
  const next = [0, 0, 0];
  return DEAL.map((row, w) => [...row].map((c, i) => { const task = c.charCodeAt(0) - 65; const t = TASKS[task]![next[task]!++]!; return i === (w ? 0 : 1) ? { ...t, active: true } : t; }));
})();
export const DEMO_TAB_COUNT = DEMO_WINDOWS.flat().length;
/** Links left open by the demo's “next morning” step. */
export const DEMO_MORNING = new Set(['https://mail.campus.example/inbox', 'https://netnotes.example/bgp/path-selection', 'https://codehost.example/studio/board/issues/231', 'https://weather.now.example/islamabad']);
