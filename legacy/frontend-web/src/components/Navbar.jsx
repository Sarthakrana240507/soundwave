import React from 'react';
import { useAuth } from '../context/AuthContext';
import { Bell, LogOut, Moon, Sun, User as UserIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTheme } from '../context/ThemeContext';

const Navbar = () => {
    const { currentUser, profile, logout } = useAuth();
    const { theme, toggleTheme } = useTheme();

    return (
        <div className="h-20 w-full glass flex items-center justify-between px-8 sticky top-0 z-50 border-b border-white/5">
            <div className="flex-1"></div>
            <div className="flex items-center gap-6">
                <button
                    onClick={toggleTheme}
                    className="p-2 hover:bg-white/10 rounded-full transition-colors text-gray-400 hover:text-white"
                    aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                    title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
                >
                    {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
                </button>
                <Link to="/notifications" className="p-2 hover:bg-white/10 rounded-full transition-colors text-gray-400 hover:text-white">
                    <Bell size={20} />
                </Link>
                <Link to="/profile" className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center border border-primary/50 overflow-hidden">
                        {profile?.avatar || currentUser?.photoURL ? (
                            <img src={profile?.avatar || currentUser.photoURL} alt="Profile" className="w-full h-full object-cover" />
                        ) : (
                            <UserIcon size={20} className="text-primary" />
                        )}
                    </div>
                    <span className="font-medium">{profile?.name || currentUser?.displayName || 'User'}</span>
                </Link>
                <button 
                    onClick={() => logout()}
                    className="p-2 hover:bg-white/10 rounded-full transition-colors text-gray-400 hover:text-white"
                >
                    <LogOut size={20} />
                </button>
            </div>
        </div>
    );
};

export default Navbar;
