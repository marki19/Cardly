import { useState, useCallback } from 'react';
import type { AlertItem } from '../screens/AlertsScreen';

const INITIAL_ALERTS: AlertItem[] = [
  {
    id: 'welcome',
    title: 'Welcome!',
    message: 'Welcome to Cardly! 🔥 Start creating your first collection and master any topic today.',
    date: new Date().toISOString(),
    type: 'info',
    read: false,
  },
];

export function useAlerts() {
  const [alerts, setAlerts] = useState<AlertItem[]>(INITIAL_ALERTS);

  const removeAlert = useCallback((id: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const markAlertAsRead = useCallback((id: string) => {
    setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, read: true } : a)));
  }, []);

  const markAllAlertsAsRead = useCallback(() => {
    setAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
  }, []);

  const clearAllAlerts = useCallback(() => {
    setAlerts([]);
  }, []);

  return {
    alerts,
    setAlerts,
    removeAlert,
    markAlertAsRead,
    markAllAlertsAsRead,
    clearAllAlerts,
  };
}
