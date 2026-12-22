import type { SVGProps } from 'react';

const paths = {
  person: <><circle cx="12" cy="7" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  cloud: <path d="M7 19h11a4.5 4.5 0 1 0-.7-9A6.5 6.5 0 0 0 4.6 11 4.2 4.2 0 0 0 7 19Z" />,
  code: <path d="m7 6-5 6 5 6m10-12 5 6-5 6M14 3l-4 18" />,
  archive: <><path d="M4 9h16v11H4zM3 4h18v5H3zM10 13h4" /></>,
  work: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></>,
  tasks: <><path d="M12 3v11m-4-4 4 4 4-4M4 15v5h16v-5" /></>,
  upload: <path d="M12 15V3m-4 4 4-4 4 4M4 15v5h16v-5" />,
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></>,
  settings: <><path d="m10 3-.6 2.4-2 .9L5 5.5 3 9l1.8 1.7v2.6L3 15l2 3.5 2.4-.8 2 .9L10 21h4l.6-2.4 2-.9 2.4.8 2-3.5-1.8-1.7v-2.6L21 9l-2-3.5-2.4.8-2-.9L14 3Z" /><circle cx="12" cy="12" r="3" /></>,
  refresh: <><path d="M20 4v5h-5M4 20v-5h5" /><path d="M5.1 8a7.5 7.5 0 0 1 12.2-3.1L20 9M4 15l2.7 4.1A7.5 7.5 0 0 0 18.9 16" /></>,
  chevron: <path d="m6 9 6 6 6-6" />,
  arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
  external: <path d="M6 18 18 6m-8 0h8v8" />,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  folder: <path d="M3 7V5h7l2 3h9v12H3z" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  expand: <path d="M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5" />,
  plus: <path d="M5 12h14M12 5v14" />,
  minus: <path d="M5 12h14" />,
  check: <path d="m5 12 4 4L19 6" pathLength="1" />,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 8v4m0 4h.01" /></>,
  server: <><rect x="3" y="4" width="18" height="7" rx="2" /><rect x="3" y="13" width="18" height="7" rx="2" /><path d="M7 7.5h.01M7 16.5h.01m4-9h6m-6 9h6" /></>,
  shield: <><path d="m12 3 8 3v5c0 4.5-3 7.5-8 10-5-2.5-8-5.5-8-10V6l8-3Z" /><path d="m9 12 2 2 4-4" /></>,
  pause: <path d="M9 5v14m6-14v14" />,
  play: <path d="m9 5 11 7-11 7Z" />,
  component: <><rect x="3" y="3" width="8" height="8" rx="2" /><rect x="13" y="3" width="8" height="8" rx="2" /><rect x="3" y="13" width="8" height="8" rx="2" /><rect x="13" y="13" width="8" height="8" rx="2" /></>,
};

export function Icon({ name, ...props }: SVGProps<SVGSVGElement> & { name: keyof typeof paths }) {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" {...props}>{paths[name]}</svg>;
}
