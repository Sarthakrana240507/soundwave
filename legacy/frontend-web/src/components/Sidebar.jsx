import React from 'react';
import { NavLink } from 'react-router-dom';
import { Bell, Gauge, Home, Search, Library, Music2, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const Sidebar = () => {
    const { profile } = useAuth();

    return (
        <div className="w-64 glass h-full flex flex-col p-6 hidden md:flex border-r border-white/5">
            <div className="flex items-center gap-3 mb-10 px-2">
                <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center shadow-[0_0_20px_rgba(29,185,84,0.4)]">
                    <Music2 size={24} color="white" />
                </div>
                <h1 className="text-2xl font-bold tracking-tight">SoundWave</h1>
            </div>

            <nav className="flex-1 space-y-1">
                <NavItem to="/" icon={<Home size={20} />} label="Home" />
                <NavItem to="/search" icon={<Search size={20} />} label="Search" />
                <NavItem to="/library" icon={<Library size={20} />} label="Your Library" />
                <NavItem to="/notifications" icon={<Bell size={20} />} label="Notifications" />
                <NavItem to="/profile" icon={<User size={20} />} label="Profile" />

                {profile?.isAdmin && (
                    <div className="pt-8 pb-4">
                        <p className="px-3 text-xs font-semibold text-gray-500 uppercase tracking-wider mb-4">Operations</p>
                        <NavItem to="/admin" icon={<Gauge size={20} />} label="Admin" />
                    </div>
                )}
            </nav>

            <div className="mt-auto glass-card p-4 rounded-2xl">
                <p className="text-xs text-gray-400 mb-2">Stream Music. Feel Every Beat.</p>
                <div className="h-1 w-full bg-white/10 rounded-full overflow-hidden">
                    <div className="h-full bg-primary w-2/3"></div>
                </div>
            </div>
        </div>
    );
};

const NavItem = ({ to, icon, label }) => (
    <NavLink
        to={to}
        className={({ isActive }) =>
            `flex items-center gap-4 px-3 py-3 rounded-xl transition-all duration-200 group ${isActive ? 'bg-primary text-white' : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`
        }
    >
        <span className="transition-transform duration-200 group-hover:scale-110">{icon}</span>
        <span className="font-medium">{label}</span>
    </NavLink>
);

export default Sidebar;
