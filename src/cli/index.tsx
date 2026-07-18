import React from 'react';
import { render } from 'ink';
import { Layout } from './components/Layout.js';

const App = () => {
  return <Layout />;
};

// Start the Ink TUI application
render(<App />);
