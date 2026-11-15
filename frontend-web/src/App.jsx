import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import Navbar from './components/Navbar';
import Player from './components/Player';
import Home from './pages/Home';
import Search from './pages/Search';
import Library from './pages/Library';
import Profile from './pages/Profile';
import Notifications from './pages/Notifications';
import Admin from './pages/Admin';
import Login from './pages/Login';
import Signup from './pages/Signup';
import { useAuth } from './context/AuthContext';
import { PlayerProvider, usePlayer } from './context/PlayerContext';

function AppContent() {
  const { currentSong } = usePlayer();
  const { currentUser } = useAuth();

  return (
    <div className="app-shell flex h-screen overflow-hidden">
      {currentUser && <Sidebar />}

      <div className="flex-1 flex flex-col relative overflow-y-auto overflow-x-hidden">
        {currentUser && <Navbar />}

        <main className={`flex-1 ${currentUser ? 'p-6 pb-32' : ''}`}>
          <Routes>
            <Route path="/" element={currentUser ? <Home /> : <Navigate to="/login" />} />
            <Route path="/search" element={currentUser ? <Search /> : <Navigate to="/login" />} />
            <Route path="/library" element={currentUser ? <Library /> : <Navigate to="/login" />} />
            <Route path="/profile" element={currentUser ? <Profile /> : <Navigate to="/login" />} />
            <Route path="/notifications" element={currentUser ? <Notifications /> : <Navigate to="/login" />} />
            <Route path="/admin" element={currentUser ? <Admin /> : <Navigate to="/login" />} />
            <Route path="/login" element={!currentUser ? <Login /> : <Navigate to="/" />} />
            <Route path="/signup" element={!currentUser ? <Signup /> : <Navigate to="/" />} />
            <Route path="*" element={<Navigate to={currentUser ? '/' : '/login'} />} />
          </Routes>
        </main>

        {currentSong && <Player />}
      </div>
    </div>
  );
}

function App() {
  return (
    <Router>
      <PlayerProvider>
        <AppContent />
      </PlayerProvider>
    </Router>
  );
}

export default App;
