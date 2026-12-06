import { useCallback, useEffect, useState } from 'react';

const loadValue = async () => 1;

export function ProbeD() {
  const [value, setValue] = useState(0);
  const load = useCallback(async () => {
    const response = await loadValue();
    setValue(response);
  }, []);
  useEffect(() => {
    void (async () => { await load(); })();
  }, [load]);
  return value;
}

export function ProbeE() {
  const [value, setValue] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => { setValue(1); }, 0);
    return () => clearTimeout(timer);
  }, []);
  return value;
}
