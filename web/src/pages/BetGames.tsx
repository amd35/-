import { useNavigate } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { BetGamesSurface } from '../components/betgames/BetGamesSurface';

/** «ألعاب الرهان» on its own route — the room opens the same stage as an overlay. */
export default function BetGames() {
  const navigate = useNavigate();

  return (
    <AppShell title="ألعاب الرهان" subtitle="رهان بذهب يلا فون الداخلي" active="games" bare>
      <BetGamesSurface onExit={() => navigate('/games')} />
    </AppShell>
  );
}
