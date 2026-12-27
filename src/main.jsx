import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import RenderErrorBoundary from './components/RenderErrorBoundary.jsx';
import './styles.css';
import './phase2.css';
import './design-system.css';
import './university-portal.css';

createRoot(document.getElementById('root')).render(<React.StrictMode><RenderErrorBoundary><BrowserRouter><ThemeProvider><AuthProvider><App /></AuthProvider></ThemeProvider></BrowserRouter></RenderErrorBoundary></React.StrictMode>);
