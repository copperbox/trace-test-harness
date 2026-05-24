import type { CSSProperties } from 'react';
import { BrowserRouter, Navigate, NavLink, Route, Routes } from 'react-router-dom';
import TeamsPage from './pages/Teams';
import TopologyPage from './pages/Topology';
import ServiceDetail from './pages/ServiceDetail';
import ScenariosPage from './pages/Scenarios';
import ActivityPage from './pages/Activity';
import SettingsPage from './pages/Settings';

const navStyle: CSSProperties = {
  display: 'flex',
  gap: '1rem',
  padding: '0.75rem 1.5rem',
  borderBottom: '1px solid #ddd',
  background: '#f7f7f7',
  fontFamily: 'system-ui, sans-serif'
};

const linkStyle = ({ isActive }: { isActive: boolean }): CSSProperties => ({
  color: isActive ? '#0366d6' : '#333',
  textDecoration: 'none',
  fontWeight: isActive ? 600 : 400
});

function Placeholder({ label }: { label: string }) {
  return (
    <div style={{ padding: '1.5rem', fontFamily: 'system-ui, sans-serif' }}>
      <h1>{label}</h1>
      <div>Coming soon</div>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <nav style={navStyle}>
        <strong style={{ marginRight: '1rem' }}>trace-test-harness</strong>
        <NavLink to="/topology" style={linkStyle}>Topology</NavLink>
        <NavLink to="/teams" style={linkStyle}>Teams</NavLink>
        <NavLink to="/services" style={linkStyle}>Service Detail</NavLink>
        <NavLink to="/scenarios" style={linkStyle}>Scenarios</NavLink>
        <NavLink to="/activity" style={linkStyle}>Activity</NavLink>
        <NavLink to="/settings" style={linkStyle}>Settings</NavLink>
      </nav>
      <Routes>
        <Route path="/" element={<Navigate to="/topology" replace />} />
        <Route path="/topology" element={<TopologyPage />} />
        <Route path="/teams" element={<TeamsPage />} />
        <Route path="/services" element={<Placeholder label="Service Detail" />} />
        <Route path="/services/:id" element={<ServiceDetail />} />
        <Route path="/scenarios" element={<ScenariosPage />} />
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Routes>
    </BrowserRouter>
  );
}
