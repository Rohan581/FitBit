import { NavLink } from 'react-router-dom';

const I = ({ d, children }) => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d ? <path d={d} /> : children}
  </svg>
);
const tabs = [
  { to: '/goals', label: 'This week', icon: <I><path d="M9 11l3 3 8-8" /><path d="M20 12v7a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h9" /></I> },
  { to: '/goals/all', label: 'Goals', icon: <I><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4.5" /><path d="M12 12h.01" /></I> },
  { to: '/goals/calendar', label: 'Calendar', icon: <I><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></I> },
  { to: '/goals/what-if', label: 'What if', icon: <I d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5" /> },
];

export default function GoalsNav() {
  return (
    <nav
      className="tab-bar flex-shrink-0 border-t border-hair"
      style={{ background: 'color-mix(in oklab, var(--bg) 80%, transparent)', backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)' }}
    >
      <div className="flex">
        {tabs.map(({ to, label, icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/goals'}
            className={({ isActive }) => `flex-1 flex flex-col items-center pt-2 pb-1 gap-0.5 transition-colors press-scale ${isActive ? 'text-tx' : 'text-tx-3'}`}
          >
            {({ isActive }) => (
              <>
                <div className="w-1 h-1 rounded-full mb-0.5 transition-colors" style={{ backgroundColor: isActive ? 'var(--goals)' : 'transparent' }} />
                {icon}
                <span className="text-[11px]">{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
