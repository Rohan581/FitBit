import { Link } from 'react-router-dom';
import { useUnread } from '../lib/unread';
import { BellIcon } from './Sidebar';

export default function Bell() {
  const n = useUnread();
  return (
    <Link to="/notifications" aria-label={n ? `Notifications, ${n} unread` : 'Notifications'} className="relative w-11 h-11 flex items-center justify-center text-tx-2 press-scale flex-shrink-0">
      <BellIcon className="w-[22px] h-[22px]" />
      {n > 0 && <span className="absolute top-1 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-danger text-white text-[11px] font-semibold flex items-center justify-center">{n > 9 ? '9+' : n}</span>}
    </Link>
  );
}
