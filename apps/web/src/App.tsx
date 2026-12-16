import { useEffect } from 'react';
import { Navigate, Route, Routes, useParams } from 'react-router';
import { localDateKey, makeSeed, parseSeed, randomToken, type Difficulty, type GameId } from '@pb/engine';
import { useSession } from './lib/session';
import { Today } from './pages/Today';
import { Rankings } from './pages/Rankings';
import { Profile } from './pages/Profile';
import { useMe } from './lib/contest';
import { NinePage } from './games/nine/NinePage';
import { EclipsePage } from './games/eclipse/EclipsePage';
import { CrownsPage } from './games/crowns/CrownsPage';
import { ThreadPage } from './games/thread/ThreadPage';
import { QuiltPage } from './games/quilt/QuiltPage';
import { BridgesPage } from './games/bridges/BridgesPage';
import { MosaicPage } from './games/mosaic/MosaicPage';
import { PinballPage } from './games/pinball/PinballPage';

const DIFFS: Difficulty[] = ['easy', 'normal', 'hard'];
const PLAYABLE: GameId[] = ['nine', 'eclipse', 'crowns', 'thread', 'quilt', 'bridges', 'mosaic'];
const asDifficulty = (s: string | undefined): Difficulty => (DIFFS.includes(s as Difficulty) ? (s as Difficulty) : 'normal');
const asGame = (s: string | undefined): GameId => (PLAYABLE.includes(s as GameId) ? (s as GameId) : 'nine');

/** `/nine`, `/eclipse/hard` → today's board. An unknown game falls back home. */
function DailyRedirect() {
  const { game, difficulty } = useParams();
  if (!PLAYABLE.includes(game as GameId)) return <Navigate to="/" replace />;
  return <Navigate to={`/g/${makeSeed(asGame(game), localDateKey(), asDifficulty(difficulty))}`} replace />;
}

function PracticeRedirect() {
  const { game, difficulty } = useParams();
  if (!PLAYABLE.includes(game as GameId)) return <Navigate to="/" replace />;
  return <Navigate to={`/g/${makeSeed(asGame(game), randomToken(), asDifficulty(difficulty))}`} replace />;
}

/** One route for every board: the seed says which game to mount. */
function Board() {
  const { seed = '' } = useParams();
  const parsed = parseSeed(seed);
  if (!parsed) return <Navigate to="/" replace />;
  switch (parsed.game) {
    case 'eclipse': return <EclipsePage />;
    case 'crowns': return <CrownsPage />;
    case 'thread': return <ThreadPage />;
    case 'quilt': return <QuiltPage />;
    case 'bridges': return <BridgesPage />;
    case 'mosaic': return <MosaicPage />;
    case 'nine': return <NinePage />;
    default: return <Navigate to="/" replace />;
  }
}

/** Fossil Isle was replaced by Volcano Expedition: old links keep their level. */
function OldFossilRedirect() {
  const { level } = useParams();
  return <Navigate to={`/arcade/volcano/${level ?? 'normal'}`} replace />;
}

export function App() {
  const init = useSession((s) => s.init);
  const userId = useSession((s) => s.userId);
  useEffect(() => { void init(); }, [init]);
  useEffect(() => { if (userId) void useMe.getState().refresh(); }, [userId]);

  return (
    <Routes>
      <Route path="/" element={<Today />} />
      <Route path="/rankings" element={<Rankings />} />
      <Route path="/me" element={<Profile />} />
      <Route path="/arcade/pinball" element={<PinballPage />} />
      <Route path="/arcade/pinball/:level" element={<PinballPage />} />
      <Route path="/arcade/manor" element={<PinballPage table="manor" />} />
      <Route path="/arcade/manor/:level" element={<PinballPage table="manor" />} />
      <Route path="/arcade/volcano" element={<PinballPage table="fossil" />} />
      <Route path="/arcade/volcano/:level" element={<PinballPage table="fossil" />} />
      <Route path="/arcade/abyss" element={<PinballPage table="abyss" />} />
      <Route path="/arcade/abyss/:level" element={<PinballPage table="abyss" />} />
      <Route path="/arcade/clockwork" element={<PinballPage table="clockwork" />} />
      <Route path="/arcade/clockwork/:level" element={<PinballPage table="clockwork" />} />
      <Route path="/arcade/derby" element={<PinballPage table="derby" />} />
      <Route path="/arcade/derby/:level" element={<PinballPage table="derby" />} />
      <Route path="/arcade/fossil" element={<Navigate to="/arcade/volcano" replace />} />
      <Route path="/arcade/fossil/:level" element={<OldFossilRedirect />} />
      <Route path="/:game" element={<DailyRedirect />} />
      <Route path="/:game/:difficulty" element={<DailyRedirect />} />
      <Route path="/practice/:game" element={<PracticeRedirect />} />
      <Route path="/practice/:game/:difficulty" element={<PracticeRedirect />} />
      <Route path="/g/:seed" element={<Board />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
