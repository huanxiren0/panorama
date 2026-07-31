import React from 'react';
import { RecorderDialog } from '../../components/RecorderDialog';

const apiUrl = (import.meta.env.VITE_API_URL as string) || '/api';
const wsUrl = (import.meta.env.VITE_WS_URL as string) ||
  `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws/agent`;

export default function RecorderPage() {
  return (
    <RecorderDialog
      wsUrl={wsUrl}
      apiUrl={apiUrl}
    />
  );
}