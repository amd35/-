import { useNavigate } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { YouTubeWatch } from '../components/youtube/YouTubeWatch';
import { Icon } from '../lib/ui';

/** «مشاهدة يوتيوب» — the same section the room opens, as a full page. */
export default function YouTube() {
  const navigate = useNavigate();

  return (
    <AppShell
      title="مشاهدة يوتيوب"
      subtitle="فيديو YouTube داخل يلا فون"
      active="home"
      right={
        <button type="button" className="icon-btn" onClick={() => navigate(-1)} aria-label="رجوع">
          <Icon name="arrowLeft" size={18} />
        </button>
      }
    >
      <div className="yt-page">
        <YouTubeWatch />
      </div>
    </AppShell>
  );
}
